import { randomInt } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Env } from '../config/env.js'
import { withTenantTransaction } from '../db/client.js'
import { AppError } from '../lib/errors.js'
import { parseCookies } from '../lib/cookies.js'
import { decryptSecret, encryptSecret, hashIp, hashUserAgent, hmacHex, randomToken, safeEqual, signCsrfToken, tokenHash } from '../lib/crypto.js'
import { hashPassword, verifyPassword } from '../lib/password.js'
import { generateTotpSecret, totpUri, verifyTotpCode } from '../lib/totp.js'
import type { AuthContext, AuthenticatedUser } from './context.js'
import { CSRF_COOKIE_NAME } from './context.js'
import { loadAuthenticatedUser } from './guards.js'
import { resolveTenantPermissions } from './tenantPermissions.js'
import {
  consumePortalOtp,
  consumeRecoveryCode,
  consumeTotpStep,
  createPortalOtp,
  createSession,
  findLatestPortalOtp,
  findOtpIdentity,
  findPasswordIdentity,
  getMemberships,
  getMfaTotp,
  getRolePermissionCodes,
  getSessionByChallengeHash,
  getSessionByTokenHash,
  incrementPortalOtpAttempts,
  insertPlatformAudit,
  listSessions,
  recordLoginFailure,
  replaceRecoveryCodes,
  resetLoginFailures,
  revokeAllSessions,
  revokeSession,
  setActiveTenant,
  setMfaVerified,
  upsertMfaTotp,
  enableMfa,
  type SessionRow,
} from './store.js'
import { serializeCookie, clearCookie } from '../lib/cookies.js'

const GENERIC_LOGIN_ERROR = 'بيانات الدخول غير صحيحة.'
const MFA_INVALID_ERROR = 'رمز المصادقة الثنائية غير صالح.'
const RECOVERY_INVALID_ERROR = 'رمز الاستعادة غير صالح أو مستخدم مسبقاً.'

const buckets = new Map<string, { count: number; resetAt: number }>()
let dummyHashPromise: Promise<string> | null = null

function rateLimit(reply: FastifyReply, key: string, max: number, windowMs: number): void {
  const now = Date.now()
  const current = buckets.get(key)
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return
  }
  current.count += 1
  if (current.count > max) {
    reply.header('retry-after', String(Math.max(1, Math.ceil((current.resetAt - now) / 1000))))
    throw new AppError({
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'تم تجاوز حد المحاولات. يُرجى المحاولة لاحقاً.',
    })
  }
}

function metadata(request: FastifyRequest, context: AuthContext) {
  return {
    ipHash: hashIp(request.ip, context.config.SESSION_PEPPER),
    userAgentHash: hashUserAgent(request.headers['user-agent'] ?? '', context.config.SESSION_PEPPER),
  }
}

function timings(context: AuthContext) {
  return {
    idleMs: context.config.SESSION_IDLE_MINUTES * 60_000,
    absoluteMs: context.config.SESSION_ABSOLUTE_HOURS * 3_600_000,
  }
}

function landingFor(scope: string, memberships: Array<{ roleName: string }>): string {
  if (scope === 'platform') return 'owner'
  if (scope === 'patient_portal') return 'portal'
  if (memberships.length === 0) return 'login'
  const role = memberships[0]!.roleName
  if (role === 'tenant_owner' || role === 'accountant') return 'settings'
  if (role === 'receptionist') return 'reception'
  return 'dashboard'
}

function sessionDto(session: SessionRow) {
  return {
    id: session.sessionId,
    scope: session.scope,
    status: session.status,
    activeTenantId: session.activeTenantId,
    createdAt: session.createdAt.toISOString(),
    lastSeenAt: session.lastSeenAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
    mfaVerifiedAt: session.mfaVerifiedAt?.toISOString() ?? null,
  }
}

async function dummyHash(context: AuthContext): Promise<string> {
  dummyHashPromise ??= hashPassword('Synthetic-Dummy-Password-!42', context.config)
  return dummyHashPromise
}

function setAuthCookies(reply: FastifyReply, context: AuthContext, token: string, csrfToken: string): void {
  const options = {
    httpOnly: true,
    secure: context.secureCookies,
    sameSite: context.sameSite,
    path: '/',
    maxAge: context.config.SESSION_IDLE_MINUTES * 60,
  }
  reply.header('set-cookie', [
    serializeCookie(context.sessionCookieName, token, options),
    serializeCookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      secure: context.secureCookies,
      sameSite: context.sameSite,
      path: '/',
      maxAge: context.config.SESSION_IDLE_MINUTES * 60,
    }),
  ])
  // Session rotation also rotates the CSRF cookie. Browser clients cannot read
  // the Set-Cookie value from fetch, so expose the new token explicitly.
  reply.header('x-csrf-token', csrfToken)
}

function clearAuthCookies(reply: FastifyReply, context: AuthContext): void {
  reply.header('set-cookie', [
    clearCookie(context.sessionCookieName, context.secureCookies, context.sameSite),
    clearCookie(CSRF_COOKIE_NAME, context.secureCookies, context.sameSite),
  ])
}

async function revokeCookieSession(request: FastifyRequest, context: AuthContext): Promise<void> {
  const token = parseCookies(request.headers.cookie)[context.sessionCookieName]
  if (!token) return
  const session = await getSessionByTokenHash(context.pools.platform, tokenHash(token, context.config.SESSION_PEPPER))
  if (session && session.status !== 'revoked') await revokeSession(context.pools.platform, session.sessionId)
}

async function rotateSession(
  request: FastifyRequest,
  reply: FastifyReply,
  context: AuthContext,
  auth: AuthenticatedUser,
  overrides: { activeTenantId?: string | null; mfaVerifiedAt?: Date | null } = {},
): Promise<SessionRow> {
  await revokeSession(context.pools.platform, auth.session.sessionId)
  const token = randomToken(32)
  const csrfToken = signCsrfToken(randomToken(32), context.config.SESSION_PEPPER)
  const session = await createSession(context.pools.platform, {
    userId: auth.userId,
    tokenHash: tokenHash(token, context.config.SESSION_PEPPER),
    csrfHash: tokenHash(csrfToken, context.config.SESSION_PEPPER),
    scope: auth.session.scope,
    activeTenantId: overrides.activeTenantId === undefined ? auth.session.activeTenantId : overrides.activeTenantId,
    mfaVerifiedAt: overrides.mfaVerifiedAt === undefined ? auth.session.mfaVerifiedAt : overrides.mfaVerifiedAt,
    ...metadata(request, context),
    ...timings(context),
  })
  setAuthCookies(reply, context, token, csrfToken)
  auth.session = session
  request.auth = auth
  return session
}

async function effectivePermissions(context: AuthContext, auth: AuthenticatedUser) {
  let platformPermissions: string[] = []
  if (auth.session.scope === 'platform' && auth.platformAdmin) {
    const roleId = (
      await context.pools.platform.query<{ roleId: string }>(
        `SELECT role_id::text AS "roleId" FROM roles WHERE scope = 'platform' AND name = $1`,
        [auth.platformAdmin!.roleName],
      )
    ).rows[0]?.roleId
    platformPermissions = roleId ? await getRolePermissionCodes(context.pools.platform, roleId) : []
  }

  let tenantPermissions: string[] = []
  const tenantId = auth.session.activeTenantId
  if (auth.session.scope === 'tenant_staff' && tenantId) {
    const membership = auth.memberships.find((item) => item.tenantId === tenantId)
    if (membership) {
      tenantPermissions = await resolveTenantPermissions(context, tenantId, auth.userId, membership)
    }
  }
  return { platformPermissions, tenantPermissions }
}

function mfaState(auth: AuthenticatedUser) {
  const privilegedRole =
    auth.session.scope === 'platform' ||
    auth.memberships.some((membership) => membership.tenantId === auth.session.activeTenantId && membership.roleName === 'tenant_owner')
  return {
    enabled: Boolean(auth.mfaEnabledAt),
    verifiedInSession: Boolean(auth.session.mfaVerifiedAt),
    enrollmentRequired: privilegedRole && !auth.mfaEnabledAt,
  }
}

export function createAuthService(context: AuthContext) {
  return {
    createCsrf(reply: FastifyReply) {
      const token = signCsrfToken(randomToken(32), context.config.SESSION_PEPPER)
      reply.header(
        'set-cookie',
        serializeCookie(CSRF_COOKIE_NAME, token, {
          httpOnly: false,
          secure: context.secureCookies,
          sameSite: context.sameSite,
          maxAge: 600,
        }),
      )
      return { csrfToken: token }
    },

    async login(request: FastifyRequest, reply: FastifyReply, body: { identifier: string; password: string }) {
      const identifier = body.identifier.trim().toLowerCase()
      const keyHash = hmacHex(context.config.SESSION_PEPPER, `identity:${identifier}`)
      const { ipHash, userAgentHash } = metadata(request, context)
      rateLimit(reply, `login:${keyHash}:${ipHash}`, context.config.LOGIN_MAX_ATTEMPTS, context.config.LOGIN_LOCK_MINUTES * 60_000)

      const identity = await findPasswordIdentity(context.pools.platform, keyHash)
      const locked = identity?.lockedUntil ? new Date(identity.lockedUntil).getTime() > Date.now() : false
      const matches = locked
        ? false
        : await verifyPassword(identity?.passwordHash ?? (await dummyHash(context)), body.password)

      if (!identity || locked || !identity.passwordHash || !matches || identity.userStatus !== 'active') {
        if (identity && !locked) {
          const attempts = identity.failedAttempts + 1
          const until = attempts >= context.config.LOGIN_MAX_ATTEMPTS
            ? new Date(Date.now() + context.config.LOGIN_LOCK_MINUTES * 60_000)
            : null
          await recordLoginFailure(context.pools.platform, identity.identityId, attempts, until)
        }
        if (identity?.platformAdminId) {
          await insertPlatformAudit(context.pools.platform, {
            adminId: identity.platformAdminId,
            action: 'platform_login_failed',
            targetType: 'platform_admin',
            targetId: identity.platformAdminId,
            reason: 'Invalid password or locked identity',
            ipHash,
          })
        }
        throw new AppError({ status: 401, code: 'CREDENTIALS_INVALID', message: GENERIC_LOGIN_ERROR })
      }

      await resetLoginFailures(context.pools.platform, identity.identityId)
      await revokeCookieSession(request, context)

      const scope = identity.platformAdminId ? 'platform' : 'tenant_staff'
      const mfaRequired = Boolean(identity.platformAdminId && identity.platformMfaRequired)
      const memberships = scope === 'tenant_staff' ? await getMemberships(context.pools.platform, identity.userId) : []

      if (mfaRequired && identity.mfaEnabledAt) {
        const challengeId = randomToken(32)
        const pending = await createSession(context.pools.platform, {
          userId: identity.userId,
          tokenHash: tokenHash(randomToken(32), context.config.SESSION_PEPPER),
          csrfHash: tokenHash(challengeId, context.config.SESSION_PEPPER),
          challengeHash: tokenHash(challengeId, context.config.SESSION_PEPPER),
          scope,
          status: 'pending_mfa',
          ipHash,
          userAgentHash,
          ...timings(context),
        })
        return {
          status: 'mfa_required',
          challengeId,
          expiresAt: pending.expiresAt.toISOString(),
        }
      }

      const token = randomToken(32)
      const csrfToken = signCsrfToken(randomToken(32), context.config.SESSION_PEPPER)
      await createSession(context.pools.platform, {
        userId: identity.userId,
        tokenHash: tokenHash(token, context.config.SESSION_PEPPER),
        csrfHash: tokenHash(csrfToken, context.config.SESSION_PEPPER),
        scope,
        ipHash,
        userAgentHash,
        ...timings(context),
      })
      setAuthCookies(reply, context, token, csrfToken)

      if (identity.platformAdminId) {
        await insertPlatformAudit(context.pools.platform, {
          adminId: identity.platformAdminId,
          action: 'platform_login_success',
          targetType: 'platform_admin',
          targetId: identity.platformAdminId,
          reason: 'Password authentication',
          ipHash,
        })
      }

      return {
        status: 'ok',
        scope,
        landing: landingFor(scope, memberships),
        mfaEnrollmentRequired: mfaRequired && !identity.mfaEnabledAt,
        user: { id: identity.userId, fullName: identity.fullName },
      }
    },

    async verifyMfa(request: FastifyRequest, reply: FastifyReply, body: { challengeId?: string; code?: string; recoveryCode?: string }) {
      const { ipHash } = metadata(request, context)
      const challengeId = body.challengeId
      rateLimit(reply, `mfa:${challengeId ?? request.ip}:${ipHash}`, 5, 5 * 60_000)

      let targetSession: SessionRow
      let userId: string
      let scope: 'platform' | 'tenant_staff'

      if (challengeId) {
        const pending = await getSessionByChallengeHash(context.pools.platform, tokenHash(challengeId, context.config.SESSION_PEPPER))
        if (!pending || pending.status !== 'pending_mfa') {
          throw new AppError({ status: 401, code: 'MFA_CHALLENGE_INVALID', message: 'انتهت جلسة التحقق أو هي غير صالحة.' })
        }
        targetSession = pending
        userId = pending.userId
        scope = pending.scope as 'platform' | 'tenant_staff'
      } else {
        const auth = await loadAuthenticatedUser(request, context)
        targetSession = auth.session
        userId = auth.userId
        scope = auth.session.scope as 'platform' | 'tenant_staff'
      }

      let verifiedStep: number | null = null
      if (body.recoveryCode) {
        const consumedUserId = await consumeRecoveryCode(context.pools.platform, tokenHash(body.recoveryCode.trim(), context.config.SESSION_PEPPER))
        if (!consumedUserId || consumedUserId !== userId) {
          throw new AppError({ status: 401, code: 'MFA_INVALID', message: RECOVERY_INVALID_ERROR })
        }
      } else {
        if (!body.code) throw new AppError({ status: 400, code: 'MFA_CODE_REQUIRED', message: 'يرجى إدخال رمز المصادقة.' })
        const record = await getMfaTotp(context.pools.platform, userId)
        if (!record?.enabledAt) throw new AppError({ status: 403, code: 'MFA_NOT_ENROLLED', message: 'لم يتم تفعيل المصادقة الثنائية.' })
        const secret = decryptSecret(record.secretEncrypted, context.config.MFA_ENCRYPTION_KEY)
        const result = verifyTotpCode(secret, body.code)
        if (!result.valid || result.step === undefined || (record.lastUsedStep !== null && result.step <= record.lastUsedStep)) {
          throw new AppError({ status: 401, code: 'MFA_INVALID', message: MFA_INVALID_ERROR })
        }
        const accepted = await consumeTotpStep(context.pools.platform, userId, result.step)
        if (!accepted) throw new AppError({ status: 401, code: 'MFA_INVALID', message: MFA_INVALID_ERROR })
        verifiedStep = result.step
      }

      if (challengeId) {
        await revokeSession(context.pools.platform, targetSession.sessionId)
        const token = randomToken(32)
        const csrfToken = signCsrfToken(randomToken(32), context.config.SESSION_PEPPER)
        await createSession(context.pools.platform, {
          userId,
          tokenHash: tokenHash(token, context.config.SESSION_PEPPER),
          csrfHash: tokenHash(csrfToken, context.config.SESSION_PEPPER),
          scope,
          ipHash,
          userAgentHash: targetSession.userAgentHash,
          mfaVerifiedAt: new Date(),
          ...timings(context),
        })
        setAuthCookies(reply, context, token, csrfToken)
        return { status: 'ok', scope, landing: scope === 'platform' ? 'owner' : 'dashboard', verifiedStep }
      }

      const auth = await loadAuthenticatedUser(request, context)
      await setMfaVerified(context.pools.platform, auth.session.sessionId, new Date())
      await rotateSession(request, reply, context, auth, { mfaVerifiedAt: new Date() })
      return { status: 'ok', scope, verifiedStep }
    },

    async logout(request: FastifyRequest, reply: FastifyReply) {
      const token = parseCookies(request.headers.cookie)[context.sessionCookieName]
      if (token) {
        const session = await getSessionByTokenHash(context.pools.platform, tokenHash(token, context.config.SESSION_PEPPER))
        if (session) await revokeSession(context.pools.platform, session.sessionId)
      }
      clearAuthCookies(reply, context)
      return { status: 'ok' }
    },

    async logoutAll(request: FastifyRequest, reply: FastifyReply) {
      const auth = await loadAuthenticatedUser(request, context)
      await revokeAllSessions(context.pools.platform, auth.userId)
      clearAuthCookies(reply, context)
      return { status: 'ok' }
    },

    async me(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      const permissions = await effectivePermissions(context, auth)
      const memberships = auth.memberships.map((membership) => ({
        tenantId: membership.tenantId,
        roleName: membership.roleName,
        branchId: membership.branchId,
      }))
      return {
        status: 'ok',
        user: { id: auth.userId, fullName: auth.fullName },
        scope: auth.session.scope,
        activeTenantId: auth.session.activeTenantId,
        landing: landingFor(auth.session.scope, auth.memberships),
        mfa: mfaState(auth),
        memberships,
        permissions,
        session: sessionDto(auth.session),
      }
    },

    async tenants(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      if (auth.session.scope !== 'tenant_staff') return { items: [] }
      return {
        items: auth.memberships.map((membership) => ({
          tenantId: membership.tenantId,
          roleName: membership.roleName,
          branchId: membership.branchId,
        })),
      }
    },

    async permissions(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      return effectivePermissions(context, auth)
    },

    async selectTenant(request: FastifyRequest, reply: FastifyReply, body: { tenantId?: string }) {
      const auth = await loadAuthenticatedUser(request, context)
      if (auth.session.scope !== 'tenant_staff') {
        throw new AppError({ status: 403, code: 'TENANT_SCOPE_FORBIDDEN', message: 'هذه الواجهة مخصصة لمستخدمي العيادات.' })
      }
      let tenantId = body.tenantId
      if (!tenantId) {
        if (auth.memberships.length === 0) {
          throw new AppError({ status: 403, code: 'TENANT_FORBIDDEN', message: 'لا تملك عيادات مرتبطة بحسابك.' })
        }
        if (auth.memberships.length > 1) {
          throw new AppError({ status: 409, code: 'TENANT_AMBIGUOUS', message: 'يرجى تحديد العيادة المطلوبة.' })
        }
        tenantId = auth.memberships[0]!.tenantId
      }
      const membership = auth.memberships.find((item) => item.tenantId === tenantId)
      if (!membership || membership.membershipStatus !== 'active') {
        throw new AppError({ status: 403, code: 'TENANT_FORBIDDEN', message: 'لا تملك صلاحية الوصول إلى هذه العيادة.' })
      }
      await setActiveTenant(context.pools.platform, auth.session.sessionId, tenantId)
      await rotateSession(request, reply, context, auth, { activeTenantId: tenantId })
      return { status: 'ok', tenantId, roleName: membership.roleName }
    },

    async sessions(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      const sessions = await listSessions(context.pools.platform, auth.userId)
      return { items: sessions.map(sessionDto) }
    },

    async revokeSession(request: FastifyRequest, reply: FastifyReply, sessionId: string) {
      const auth = await loadAuthenticatedUser(request, context)
      const sessions = await listSessions(context.pools.platform, auth.userId)
      if (!sessions.some((session) => session.sessionId === sessionId)) {
        throw new AppError({ status: 404, code: 'SESSION_NOT_FOUND', message: 'الجلسة غير موجودة.' })
      }
      await revokeSession(context.pools.platform, sessionId)
      if (auth.session.sessionId === sessionId) clearAuthCookies(reply, context)
      return { status: 'ok' }
    },

    async enrollTotp(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      if (auth.mfaEnabledAt && !auth.session.mfaVerifiedAt) {
        throw new AppError({ status: 403, code: 'MFA_REQUIRED', message: 'يلزم التحقق من المصادقة الثنائية قبل تغيير إعداداتها.' })
      }
      const secret = generateTotpSecret()
      await upsertMfaTotp(context.pools.platform, auth.userId, encryptSecret(secret, context.config.MFA_ENCRYPTION_KEY))
      return {
        secret,
        uri: totpUri(secret, auth.fullName),
        note: 'احتفظ بالسر في تطبيق مصادقة قبل المتابعة؛ لن يظهر مرة أخرى.',
      }
    },

    async activateTotp(request: FastifyRequest, reply: FastifyReply, body: { code: string }) {
      const auth = await loadAuthenticatedUser(request, context)
      const record = await getMfaTotp(context.pools.platform, auth.userId)
      if (!record) throw new AppError({ status: 400, code: 'MFA_NOT_ENROLLED', message: 'ابدأ التسجيل أولاً.' })
      if (record.enabledAt && !auth.session.mfaVerifiedAt) {
        throw new AppError({ status: 403, code: 'MFA_REQUIRED', message: 'يلزم التحقق من المصادقة الثنائية قبل تغيير إعداداتها.' })
      }
      const secret = decryptSecret(record.secretEncrypted, context.config.MFA_ENCRYPTION_KEY)
      const result = verifyTotpCode(secret, body.code)
      if (!result.valid || result.step === undefined || (record.lastUsedStep !== null && result.step <= record.lastUsedStep)) {
        throw new AppError({ status: 401, code: 'MFA_INVALID', message: MFA_INVALID_ERROR })
      }
      await enableMfa(context.pools.platform, auth.userId, result.step)
      const recoveryCodes = Array.from({ length: 8 }, () => randomToken(9))
      await replaceRecoveryCodes(
        context.pools.platform,
        auth.userId,
        recoveryCodes.map((code) => tokenHash(code, context.config.SESSION_PEPPER)),
      )
      await rotateSession(request, reply, context, auth, { mfaVerifiedAt: new Date() })
      return { status: 'ok', recoveryCodes }
    },

    async recoveryCodes(request: FastifyRequest, reply: FastifyReply) {
      const auth = await loadAuthenticatedUser(request, context)
      if (auth.mfaEnabledAt && !auth.session.mfaVerifiedAt) {
        throw new AppError({ status: 403, code: 'MFA_REQUIRED', message: 'يلزم التحقق من المصادقة الثنائية لهذه الجلسة.' })
      }
      const codes = Array.from({ length: 8 }, () => randomToken(9))
      await replaceRecoveryCodes(
        context.pools.platform,
        auth.userId,
        codes.map((code) => tokenHash(code, context.config.SESSION_PEPPER)),
      )
      await rotateSession(request, reply, context, auth)
      return { status: 'ok', recoveryCodes: codes }
    },

    async tenantContext(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      const tenantId = auth.session.activeTenantId!
      const settingsCount = await withTenantTransaction(context.pools.tenant, tenantId, async (client) => {
        const result = await client.query<{ total: string }>('SELECT count(*)::text AS total FROM clinic_settings')
        return Number(result.rows[0]?.total ?? 0)
      })
      return {
        status: 'ok',
        tenantId,
        roleName: auth.tenant?.membership.roleName ?? null,
        permissions: auth.tenant?.permissions ?? [],
        settingsCount,
      }
    },

    async platformContext(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      const permissions = await effectivePermissions(context, auth)
      return {
        status: 'ok',
        platformAdminId: auth.platformAdmin?.platformAdminId ?? null,
        permissions: permissions.platformPermissions,
      }
    },

    async otpRequest(request: FastifyRequest, reply: FastifyReply, body: { identifier: string }) {
      const identifier = body.identifier.trim().toLowerCase()
      const keyHash = hmacHex(context.config.SESSION_PEPPER, `portal:${identifier}`)
      rateLimit(reply, `portal-otp-request:${keyHash}`, 3, 10 * 60_000)
      rateLimit(reply, `portal-otp-ip:${hashIp(request.ip, context.config.SESSION_PEPPER)}`, 20, 3_600_000)

      reply.code(202)
      if (context.config.PORTAL_OTP_MODE === 'disabled') {
        throw new AppError({
          status: 503,
          code: 'PORTAL_OTP_UNAVAILABLE',
          message: 'إرسال رمز بوابة المريض غير مفعّل؛ لم يتم ربط مزوّد إرسال بعد.',
        })
      }

      const identity = await findOtpIdentity(context.pools.platform, keyHash)
      if (identity && identity.userStatus === 'active') {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
        await createPortalOtp(
          context.pools.platform,
          keyHash,
          tokenHash(code, context.config.SESSION_PEPPER),
          new Date(Date.now() + 5 * 60_000),
        )
      }
      return { status: 'accepted', message: 'إذا كان المعرّف مسجلاً في بوابة المريض، سيتم إرسال رمز لمرة واحدة.' }
    },

    async otpVerify(request: FastifyRequest, reply: FastifyReply, body: { identifier: string; code: string }) {
      if (context.config.PORTAL_OTP_MODE === 'disabled') {
        throw new AppError({
          status: 503,
          code: 'PORTAL_OTP_UNAVAILABLE',
          message: 'التحقق من رمز بوابة المريض غير مفعّل؛ لم يتم ربط مزوّد إرسال بعد.',
        })
      }
      const identifier = body.identifier.trim().toLowerCase()
      const keyHash = hmacHex(context.config.SESSION_PEPPER, `portal:${identifier}`)
      rateLimit(reply, `portal-otp-verify:${keyHash}`, 5, 5 * 60_000)

      const record = await findLatestPortalOtp(context.pools.platform, keyHash)
      if (
        !record ||
        record.consumedAt ||
        new Date(record.expiresAt).getTime() <= Date.now() ||
        record.attempts >= 5
      ) {
        throw new AppError({ status: 401, code: 'OTP_INVALID', message: 'رمز الدخول غير صالح أو منتهي.' })
      }
      if (!safeEqual(tokenHash(body.code.trim(), context.config.SESSION_PEPPER), record.codeHash)) {
        await incrementPortalOtpAttempts(context.pools.platform, record.otpId)
        throw new AppError({ status: 401, code: 'OTP_INVALID', message: 'رمز الدخول غير صالح أو منتهي.' })
      }

      const identity = await findOtpIdentity(context.pools.platform, keyHash)
      if (!identity || identity.userStatus !== 'active') {
        throw new AppError({ status: 401, code: 'OTP_INVALID', message: 'رمز الدخول غير صالح أو منتهي.' })
      }
      await consumePortalOtp(context.pools.platform, record.otpId)
      await revokeCookieSession(request, context)

      const token = randomToken(32)
      const csrfToken = signCsrfToken(randomToken(32), context.config.SESSION_PEPPER)
      await createSession(context.pools.platform, {
        userId: identity.userId,
        tokenHash: tokenHash(token, context.config.SESSION_PEPPER),
        csrfHash: tokenHash(csrfToken, context.config.SESSION_PEPPER),
        scope: 'patient_portal',
        ...metadata(request, context),
        ...timings(context),
      })
      setAuthCookies(reply, context, token, csrfToken)
      return { status: 'ok', scope: 'patient_portal', landing: 'portal' }
    },

    async portalMe(request: FastifyRequest) {
      const auth = await loadAuthenticatedUser(request, context)
      const records = await getPortalAccessForUser(context, auth.userId)
      return {
        status: 'ok',
        user: { id: auth.userId },
        patients: records.map((record) => ({
          patientId: record.patientId,
          tenantId: record.tenantId,
          relationshipCode: record.relationshipCode,
        })),
      }
    },
  }
}

export async function getPortalAccessForUser(context: AuthContext, userId: string) {
  const result = await context.pools.platform.query<{
    patientId: string
    tenantId: string
    relationshipCode: string
  }>(
    `SELECT patient_id::text AS "patientId", tenant_id::text AS "tenantId",
            relationship_code AS "relationshipCode"
     FROM app.portal_access($1)`,
    [userId],
  )
  return result.rows
}

export type AuthService = ReturnType<typeof createAuthService>
export type { Env }
