import type { FastifyRequest } from 'fastify'
import { AppError } from '../lib/errors.js'
import { parseCookies } from '../lib/cookies.js'
import { tokenHash } from '../lib/crypto.js'
import type { AuthContext, AuthenticatedUser } from './context.js'
import { resolveTenantPermissions } from './tenantPermissions.js'
import {
  getMemberships,
  getPlatformAdmin,
  getRolePermissionCodes,
  getSessionByTokenHash,
  getUser,
  revokeSession,
  touchSession,
} from './store.js'

function unauthorized(code: string, message: string): AppError {
  return new AppError({ status: 401, code, message })
}

export async function loadAuthenticatedUser(request: FastifyRequest, context: AuthContext): Promise<AuthenticatedUser> {
  if (request.auth) return request.auth

  const cookies = parseCookies(request.headers.cookie)
  const token = cookies[context.sessionCookieName]
  if (!token) throw unauthorized('AUTHENTICATION_REQUIRED', 'يرجى تسجيل الدخول أولاً.')

  const session = await getSessionByTokenHash(context.pools.platform, tokenHash(token, context.config.SESSION_PEPPER))
  if (!session || session.status !== 'active' || session.revokedAt) {
    throw unauthorized('SESSION_INVALID', 'انتهت الجلسة أو تم إلغاؤها. يرجى تسجيل الدخول من جديد.')
  }

  const now = Date.now()
  if (new Date(session.expiresAt).getTime() <= now || new Date(session.absoluteExpiresAt).getTime() <= now) {
    await revokeSession(context.pools.platform, session.sessionId, 'expired')
    throw unauthorized('SESSION_EXPIRED', 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول من جديد.')
  }

  const user = await getUser(context.pools.platform, session.userId)
  if (!user || user.status !== 'active') {
    throw unauthorized('USER_INACTIVE', 'الحساب غير متاح حالياً.')
  }

  await touchSession(context.pools.platform, session.sessionId, context.config.SESSION_IDLE_MINUTES * 60_000)
  const platformAdmin = session.scope === 'platform' ? await getPlatformAdmin(context.pools.platform, user.userId) : null
  const memberships = session.scope === 'tenant_staff' ? await getMemberships(context.pools.platform, user.userId) : []

  const authenticated: AuthenticatedUser = {
    userId: user.userId,
    fullName: user.fullName,
    status: user.status,
    mfaEnabledAt: user.mfaEnabledAt,
    session: { ...session, lastSeenAt: new Date(), expiresAt: new Date(now + context.config.SESSION_IDLE_MINUTES * 60_000) },
    platformAdmin,
    memberships,
  }
  request.auth = authenticated
  return authenticated
}

export function requireAuth(context: AuthContext) {
  return async (request: FastifyRequest): Promise<void> => {
    await loadAuthenticatedUser(request, context)
  }
}

function assertMfaForPrivilegedRole(auth: AuthenticatedUser, mfaRequired: boolean): void {
  if (!mfaRequired) return
  if (!auth.mfaEnabledAt) {
    throw new AppError({
      status: 403,
      code: 'MFA_ENROLLMENT_REQUIRED',
      message: 'يجب تفعيل المصادقة الثنائية قبل استخدام هذه الصلاحية.',
    })
  }
  if (!auth.session.mfaVerifiedAt) {
    throw new AppError({
      status: 403,
      code: 'MFA_REQUIRED',
      message: 'يلزم التحقق من المصادقة الثنائية لهذه الجلسة.',
    })
  }
}

export function requirePlatformPermission(context: AuthContext, requiredCodes: string[]) {
  return async (request: FastifyRequest): Promise<void> => {
    const auth = await loadAuthenticatedUser(request, context)
    if (auth.session.scope !== 'platform' || !auth.platformAdmin) {
      throw new AppError({ status: 403, code: 'PLATFORM_FORBIDDEN', message: 'هذه الصلاحية مخصصة لمالك المنصة فقط.' })
    }
    assertMfaForPrivilegedRole(auth, auth.platformAdmin.mfaRequired)

    const roleResult = await context.pools.platform.query<{ roleId: string }>(
      `SELECT role_id::text AS "roleId" FROM roles
       WHERE scope = 'platform' AND name = $1`,
      [auth.platformAdmin.roleName],
    )
    const roleId = roleResult.rows[0]?.roleId
    if (!roleId) throw new Error('Platform admin role is missing; run database migrations')
    const granted = await getRolePermissionCodes(context.pools.platform, roleId)
    if (!requiredCodes.some((code) => granted.includes(code))) {
      throw new AppError({ status: 403, code: 'PERMISSION_DENIED', message: 'لا تملك الصلاحية المطلوبة.' })
    }
  }
}

export function requireTenantPermission(context: AuthContext, requiredCodes: string[]) {
  return async (request: FastifyRequest): Promise<void> => {
    const auth = await loadAuthenticatedUser(request, context)
    if (auth.session.scope !== 'tenant_staff') {
      throw new AppError({ status: 403, code: 'TENANT_SCOPE_FORBIDDEN', message: 'هذه الصلاحية مخصصة لمستخدمي العيادات.' })
    }
    const tenantId = auth.session.activeTenantId
    if (!tenantId) {
      throw new AppError({ status: 409, code: 'TENANT_NOT_SELECTED', message: 'يرجى اختيار العيادة أولاً.' })
    }

    const membership = auth.memberships.find((item) => item.tenantId === tenantId)
    if (!membership || membership.membershipStatus !== 'active') {
      throw new AppError({ status: 403, code: 'TENANT_FORBIDDEN', message: 'لا تملك صلاحية الوصول إلى هذه العيادة.' })
    }

    assertMfaForPrivilegedRole(auth, membership.roleName === 'tenant_owner')

    const permissions = await resolveTenantPermissions(context, tenantId, auth.userId, membership)
    if (!requiredCodes.some((code) => permissions.includes(code))) {
      throw new AppError({ status: 403, code: 'PERMISSION_DENIED', message: 'لا تملك الصلاحية المطلوبة.' })
    }
    auth.tenant = { membership, permissions }
  }
}

/**
 * Allows either platform or tenant staff on shared billing read/manage routes.
 * The scope is decided from the verified session, never from a request field.
 */
export function requirePlatformOrTenantPermission(
  context: AuthContext,
  platformCodes: string[],
  tenantCodes: string[],
) {
  const platformGuard = requirePlatformPermission(context, platformCodes)
  const tenantGuard = requireTenantPermission(context, tenantCodes)
  return async (request: FastifyRequest): Promise<void> => {
    const auth = await loadAuthenticatedUser(request, context)
    if (auth.session.scope === 'platform') return platformGuard(request)
    if (auth.session.scope === 'tenant_staff') return tenantGuard(request)
    throw new AppError({
      status: 403,
      code: 'SCOPE_FORBIDDEN',
      message: 'هذه الصلاحية مخصصة لمستخدمي المنصة أو العيادات فقط.',
    })
  }
}

export function requirePortalSession(context: AuthContext) {
  return async (request: FastifyRequest): Promise<void> => {
    const auth = await loadAuthenticatedUser(request, context)
    if (auth.session.scope !== 'patient_portal') {
      throw new AppError({ status: 403, code: 'PORTAL_SCOPE_FORBIDDEN', message: 'هذه الواجهة مخصصة بوابة المريض فقط.' })
    }
  }
}
