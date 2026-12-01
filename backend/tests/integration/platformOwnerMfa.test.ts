import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { bootstrapPlatformOwner, BootstrapError } from '../../src/db/bootstrapOwner.js'
import { tokenHash } from '../../src/lib/crypto.js'
import { generateTotpCode } from '../../src/lib/totp.js'
import { syntheticPassword, testEnv } from '../config.js'
import { buildTestApp, CookieJar, createPasswordUser, createTenant, deleteJson, getJson, postJson } from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'

const ownerIdentifier = 'owner.mfa@synthetic.example'
const ownerPassword = 'Owner-Password-2026!'
const env = testEnv()

let db: TestDatabase
let app: FastifyInstance
let tenantId: string
let recoveryCodes: string[] = []
const usedRecoveryCodes = new Set<string>()

async function waitForNextTotpStep(): Promise<void> {
  const startStep = Math.floor(Date.now() / 30_000)
  while (Math.floor(Date.now() / 30_000) === startStep) {
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

beforeAll(async () => {
  db = await startTestDatabase()
  tenantId = await createTenant(db.pools, 'owner-mfa-tenant')
  await createPasswordUser(db.pools, {
    identifier: 'existing.tenant.user@synthetic.example',
    password: syntheticPassword,
    fullName: 'Existing Tenant User',
    roleName: 'doctor',
    tenantId,
  })
  app = await buildTestApp(db.pools, { LOGIN_MAX_ATTEMPTS: 10 })
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Platform Owner bootstrap and MFA', () => {
  it('refuses to elevate an existing tenant user', async () => {
    await expect(
      bootstrapPlatformOwner(db.pools.migration, env, {
        fullName: 'Attempted Elevation',
        identifier: 'existing.tenant.user@synthetic.example',
        password: ownerPassword,
        reason: 'Synthetic unauthorized attempt',
      }),
    ).rejects.toBeInstanceOf(BootstrapError)
  })

  it('creates exactly one owner with an audit record and no plaintext password', async () => {
    const result = await bootstrapPlatformOwner(db.pools.migration, env, {
      fullName: 'Synthetic Platform Owner',
      identifier: ownerIdentifier,
      password: ownerPassword,
      reason: 'Synthetic approved bootstrap ticket',
    })
    expect(result.userId).toBeTruthy()

    const identity = await db.pools.migration.query<{ passwordHash: string }>(
      `SELECT i.password_hash AS "passwordHash" FROM identities i
       JOIN users u ON u.user_id = i.user_id WHERE u.user_id = $1 AND i.provider = 'password'`,
      [result.userId],
    )
    expect(identity.rows[0]?.passwordHash).toContain('$argon2id$')
    expect(identity.rows[0]?.passwordHash).not.toContain(ownerPassword)

    const audit = await db.pools.migration.query<{ total: string; reason: string }>(
      `SELECT count(*)::text AS total, max(reason) AS reason FROM platform_audit_logs
       WHERE action = 'platform_owner_bootstrap'`,
    )
    expect(audit.rows[0]?.total).toBe('1')
    expect(audit.rows[0]?.reason).toContain('approved')

    const roleCodes = await db.pools.migration.query<{ roleName: string; code: string }>(
      `SELECT r.name AS "roleName", p.code
       FROM roles r JOIN role_permissions rp ON rp.role_id = r.role_id
       JOIN permissions p ON p.permission_id = rp.permission_id
       WHERE r.scope = 'platform' AND p.code IN ('platform.payments.manage', 'platform.support.manage')`,
    )
    const ownerCodes = roleCodes.rows.filter((row) => row.roleName === 'platform_owner').map((row) => row.code)
    const superAdminCodes = roleCodes.rows.filter((row) => row.roleName === 'platform_super_admin').map((row) => row.code)
    expect(ownerCodes.sort()).toEqual(['platform.payments.manage', 'platform.support.manage'])
    expect(superAdminCodes).toEqual([])

    await expect(
      bootstrapPlatformOwner(db.pools.migration, env, {
        fullName: 'Second Owner',
        identifier: 'second.owner@synthetic.example',
        password: ownerPassword,
        reason: 'Synthetic duplicate attempt',
      }),
    ).rejects.toThrow(/one-time only/)
  })

  it('restricts platform privileges until MFA enrollment and verification', async () => {
    const jar = new CookieJar()
    const login = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    expect(login.statusCode).toBe(200)
    expect(login.json()).toMatchObject({ status: 'ok', scope: 'platform', mfaEnrollmentRequired: true })

    const blocked = await getJson(app, jar, '/api/v1/platform/context')
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json().code).toBe('MFA_ENROLLMENT_REQUIRED')

    const enrollment = await postJson(app, jar, '/api/v1/auth/mfa/totp/enroll', {})
    expect(enrollment.statusCode).toBe(200)
    const secret = enrollment.json().secret as string
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)

    const oldToken = jar.get('eyadaty_session')
    const activation = await postJson(app, jar, '/api/v1/auth/mfa/totp/activate', {
      code: generateTotpCode(secret),
    })
    expect(activation.statusCode).toBe(200)
    expect(activation.json().recoveryCodes).toHaveLength(8)
    recoveryCodes = activation.json().recoveryCodes as string[]
    expect(jar.get('eyadaty_session')).not.toBe(oldToken)

    const oldSession = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: `eyadaty_session=${oldToken}` },
    })
    expect(oldSession.statusCode).toBe(401)

    const context = await getJson(app, jar, '/api/v1/platform/context')
    expect(context.statusCode).toBe(200)
    expect(context.json().permissions).toContain('platform.audit.view')

    const tenantBlocked = await getJson(app, jar, '/api/v1/tenant/context')
    expect(tenantBlocked.statusCode).toBe(403)
    expect(tenantBlocked.json().code).toBe('TENANT_SCOPE_FORBIDDEN')

    const storedSecret = await db.pools.migration.query<{ secretEncrypted: string }>(
      'SELECT secret_encrypted AS "secretEncrypted" FROM mfa_totp',
    )
    expect(storedSecret.rows[0]?.secretEncrypted).not.toContain(secret)

    const storedRecovery = await db.pools.migration.query<{ codeHash: string }>(
      'SELECT code_hash AS "codeHash" FROM mfa_recovery_codes WHERE used_at IS NULL LIMIT 1',
    )
    expect(storedRecovery.rows[0]?.codeHash).not.toContain((activation.json().recoveryCodes as string[])[0]!)
  })

  it('requires MFA challenge after login, prevents replay, and supports one-time recovery codes', async () => {
    const jar = new CookieJar()
    const login = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    expect(login.statusCode).toBe(200)
    expect(login.json()).toMatchObject({ status: 'mfa_required' })
    expect(jar.get('eyadaty_session')).toBeUndefined()
    const challengeId = login.json().challengeId as string

    const wrong = await postJson(app, jar, '/api/v1/auth/mfa/verify', { challengeId, code: '000000' })
    expect(wrong.statusCode).toBe(401)
    expect(wrong.json().code).toBe('MFA_INVALID')

    const firstRecoveryCode = recoveryCodes.find((code) => !usedRecoveryCodes.has(code))!
    usedRecoveryCodes.add(firstRecoveryCode)
    const verified = await postJson(app, jar, '/api/v1/auth/mfa/verify', {
      challengeId,
      recoveryCode: firstRecoveryCode,
    })
    expect(verified.statusCode).toBe(200)
    expect((await getJson(app, jar, '/api/v1/platform/context')).statusCode).toBe(200)

    const regenerated = await postJson(app, jar, '/api/v1/auth/mfa/recovery-codes', {})
    expect(regenerated.statusCode).toBe(200)
    recoveryCodes = regenerated.json().recoveryCodes as string[]
    const recoveryCode = recoveryCodes.find((code) => !usedRecoveryCodes.has(code))!
    usedRecoveryCodes.add(recoveryCode)

    const logout = await postJson(app, jar, '/api/v1/auth/logout', {})
    expect(logout.statusCode).toBe(200)
    const secondLogin = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    expect(secondLogin.json().status).toBe('mfa_required')
    const recoveryVerify = await postJson(app, jar, '/api/v1/auth/mfa/verify', {
      challengeId: secondLogin.json().challengeId,
      recoveryCode,
    })
    expect(recoveryVerify.statusCode).toBe(200)

    const replayLogin = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    const replay = await postJson(app, jar, '/api/v1/auth/mfa/verify', {
      challengeId: replayLogin.json().challengeId,
      recoveryCode,
    })
    expect(replay.statusCode).toBe(401)
  })

  it('rejects an expired MFA challenge instead of issuing a session', async () => {
    const jar = new CookieJar()
    await postJson(app, jar, '/api/v1/auth/logout', {})
    const login = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    expect(login.json().status).toBe('mfa_required')
    const challengeId = login.json().challengeId as string

    const expired = await db.pools.migration.query(
      `UPDATE sessions
          SET expires_at = now() - interval '1 minute',
              absolute_expires_at = now() - interval '1 minute'
        WHERE challenge_hash = $1 AND status = 'pending_mfa'`,
      [tokenHash(challengeId, env.SESSION_PEPPER)],
    )
    expect(expired.rowCount).toBe(1)

    const recoveryCode = recoveryCodes.find((code) => !usedRecoveryCodes.has(code))!
    const verify = await postJson(app, jar, '/api/v1/auth/mfa/verify', { challengeId, recoveryCode })
    expect(verify.statusCode).toBe(401)
    expect(verify.json().code).toBe('MFA_CHALLENGE_INVALID')
    expect(jar.get('eyadaty_session')).toBeUndefined()
  })

  it('denies MFA replay with the same TOTP step on a fresh challenge', async () => {
    const jar = new CookieJar()
    await postJson(app, jar, '/api/v1/auth/logout', {})
    const login = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    expect(login.json().status).toBe('mfa_required')
    await waitForNextTotpStep()
    const enrollment = await db.pools.migration.query<{ secretEncrypted: string }>(
      'SELECT secret_encrypted AS "secretEncrypted" FROM mfa_totp',
    )
    const { decryptSecret } = await import('../../src/lib/crypto.js')
    const secret = decryptSecret(enrollment.rows[0]!.secretEncrypted, env.MFA_ENCRYPTION_KEY)
    const code = generateTotpCode(secret)
    const first = await postJson(app, jar, '/api/v1/auth/mfa/verify', { challengeId: login.json().challengeId, code })
    expect(first.statusCode).toBe(200)

    const secondLogin = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    const replay = await postJson(app, jar, '/api/v1/auth/mfa/verify', {
      challengeId: secondLogin.json().challengeId,
      code,
    })
    expect(replay.statusCode).toBe(401)
  })

  it('does not expose privileged navigation data to a forged tenant hint', async () => {
    const jar = new CookieJar()
    const login = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerIdentifier,
      password: ownerPassword,
    })
    const challengeId = login.json().challengeId as string
    const unusedRecoveryCode = recoveryCodes.find((code) => !usedRecoveryCodes.has(code))
    if (!unusedRecoveryCode) throw new Error('No unused recovery code available')
    usedRecoveryCodes.add(unusedRecoveryCode)
    await postJson(app, jar, '/api/v1/auth/mfa/verify', { challengeId, recoveryCode: unusedRecoveryCode })

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: `eyadaty_session=${jar.get('eyadaty_session')}`, 'x-tenant-id': tenantId },
    })
    expect(me.json().scope).toBe('platform')
    expect(me.json().memberships).toEqual([])
    await deleteJson(app, jar, `/api/v1/auth/sessions/${(await getJson(app, jar, '/api/v1/auth/sessions')).json().items[0].id}`)
  })
})
