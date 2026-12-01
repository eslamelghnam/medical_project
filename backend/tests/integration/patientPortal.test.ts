import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { hmacHex } from '../../src/lib/crypto.js'
import { hashPassword } from '../../src/lib/password.js'
import { testEnv, syntheticPassword } from '../config.js'
import { buildTestApp, CookieJar, createTenant, csrfToken, getJson, postJson, recoverOtpCode } from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'

const portalIdentifier = 'portal.patient@synthetic.example'
const wrongCodeIdentifier = 'portal.wrong@synthetic.example'
const env = testEnv()

let db: TestDatabase
let app: FastifyInstance
let disabledApp: FastifyInstance
let tenantId: string
let staffUserId: string
let portalUserId: string
let patientId: string

beforeAll(async () => {
  db = await startTestDatabase()
  tenantId = await createTenant(db.pools, 'portal-tenant')
  patientId = '3f2b7f2e-8f2a-4b7f-9c11-111111111111'

  const staff = await db.pools.migration.query<{ userId: string }>(
    `INSERT INTO users (full_name, primary_email, status) VALUES ('Synthetic Verifier', 'verifier.portal@synthetic.example', 'active')
     RETURNING user_id::text AS "userId"`,
  )
  staffUserId = staff.rows[0]!.userId

  const portalUser = await db.pools.migration.query<{ userId: string }>(
    `INSERT INTO users (full_name, primary_email, status) VALUES ('Synthetic Portal User', $1, 'active')
     RETURNING user_id::text AS "userId"`,
    [portalIdentifier],
  )
  portalUserId = portalUser.rows[0]!.userId

  await db.pools.migration.query(
    `INSERT INTO identities (user_id, provider, provider_key)
     VALUES ($1, 'otp', $2)`,
    [portalUserId, hmacHex(env.SESSION_PEPPER, `portal:${portalIdentifier}`)],
  )

  const wrongCodeUser = await db.pools.migration.query<{ userId: string }>(
    `INSERT INTO users (full_name, primary_email, status) VALUES ('Synthetic Wrong Code User', $1, 'active')
     RETURNING user_id::text AS "userId"`,
    [wrongCodeIdentifier],
  )
  await db.pools.migration.query(
    `INSERT INTO identities (user_id, provider, provider_key)
     VALUES ($1, 'otp', $2)`,
    [wrongCodeUser.rows[0]!.userId, hmacHex(env.SESSION_PEPPER, `portal:${wrongCodeIdentifier}`)],
  )

  await db.pools.migration.query(
    `INSERT INTO patient_portal_access
       (tenant_id, patient_id, user_id, relationship_code, status, verified_by_staff_id)
     VALUES ($1, $2, $3, 'guardian', 'active', $4)`,
    [tenantId, patientId, portalUserId, staffUserId],
  )

  const doctorRole = await db.pools.migration.query<{ roleId: string }>(
    "SELECT role_id::text AS \"roleId\" FROM roles WHERE scope = 'tenant' AND name = 'doctor'",
  )
  await db.pools.migration.query(
    `INSERT INTO identities (user_id, provider, provider_key, password_hash)
     VALUES ($1, 'password', $2, $3)`,
    [
      staffUserId,
      hmacHex(env.SESSION_PEPPER, 'identity:verifier.portal@synthetic.example'),
      await hashPassword(syntheticPassword, env),
    ],
  )
  await db.pools.migration.query(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status) VALUES ($1, $2, $3, 'active')`,
    [tenantId, staffUserId, doctorRole.rows[0]!.roleId],
  )

  app = await buildTestApp(db.pools, { PORTAL_OTP_MODE: 'test' })
  disabledApp = await buildTestApp(db.pools, { PORTAL_OTP_MODE: 'disabled' })
})

afterAll(async () => {
  if (app) await app.close()
  if (disabledApp) await disabledApp.close()
  if (db) await db.stop()
})

describe('patient portal authentication foundation', () => {
  it('reports honestly when no OTP delivery provider is configured', async () => {
    const jar = new CookieJar()
    const response = await postJson(disabledApp, jar, '/api/v1/portal/auth/otp/request', {
      identifier: portalIdentifier,
    })
    expect(response.statusCode).toBe(503)
    expect(response.json().code).toBe('PORTAL_OTP_UNAVAILABLE')
    expect(response.json().message).toContain('غير مفعّل')
  })

  it('fails closed when OTP verification is attempted in disabled mode', async () => {
    const jar = new CookieJar()
    const verify = await postJson(disabledApp, jar, '/api/v1/portal/auth/otp/verify', {
      identifier: portalIdentifier,
      code: '123456',
    })
    expect(verify.statusCode).toBe(503)
    expect(verify.json().code).toBe('PORTAL_OTP_UNAVAILABLE')
    expect(jar.get('eyadaty_session')).toBeUndefined()
  })

  it('never returns the OTP and rejects wrong codes', async () => {
    const jar = new CookieJar()
    const requested = await postJson(app, jar, '/api/v1/portal/auth/otp/request', { identifier: wrongCodeIdentifier })
    expect(requested.statusCode).toBe(202)
    expect(requested.body).not.toContain('code')
    expect(jar.get('eyadaty_session')).toBeUndefined()

    const wrong = await postJson(app, jar, '/api/v1/portal/auth/otp/verify', {
      identifier: wrongCodeIdentifier,
      code: '000000',
    })
    expect(wrong.statusCode).toBe(401)
    expect(wrong.json().code).toBe('OTP_INVALID')
  })

  it('creates a portal-scoped session tied to verified patient access', async () => {
    const jar = new CookieJar()
    await postJson(app, jar, '/api/v1/portal/auth/otp/request', { identifier: portalIdentifier })
    const stored = await db.pools.migration.query<{ codeHash: string }>(
      `SELECT code_hash AS "codeHash" FROM portal_otp_codes
       WHERE provider_key_hash = $1 ORDER BY created_at DESC LIMIT 1`,
      [hmacHex(env.SESSION_PEPPER, `portal:${portalIdentifier}`)],
    )
    const code = await recoverOtpCode(stored.rows[0]!.codeHash, env.SESSION_PEPPER)

    const verified = await postJson(app, jar, '/api/v1/portal/auth/otp/verify', {
      identifier: portalIdentifier,
      code,
    })
    expect(verified.statusCode).toBe(200)
    expect(verified.json()).toMatchObject({ scope: 'patient_portal', landing: 'portal' })

    const me = await getJson(app, jar, '/api/v1/auth/me')
    expect(me.json()).toMatchObject({ scope: 'patient_portal', activeTenantId: null })
    expect(me.json().memberships).toEqual([])

    const portalMe = await getJson(app, jar, '/api/v1/portal/me')
    expect(portalMe.statusCode).toBe(200)
    expect(portalMe.json().patients).toEqual([
      { patientId, tenantId, relationshipCode: 'guardian' },
    ])
    expect(portalMe.body).not.toContain('Synthetic Portal User')

    const tenantBlocked = await getJson(app, jar, '/api/v1/tenant/context')
    expect(tenantBlocked.statusCode).toBe(403)
    expect(tenantBlocked.json().code).toBe('TENANT_SCOPE_FORBIDDEN')

    const platformBlocked = await getJson(app, jar, '/api/v1/platform/context')
    expect(platformBlocked.statusCode).toBe(403)
    expect(platformBlocked.json().code).toBe('PLATFORM_FORBIDDEN')
  })

  it('does not accept a patient id from the URL as authorization', async () => {
    const jar = new CookieJar()
    await postJson(app, jar, '/api/v1/portal/auth/otp/request', { identifier: portalIdentifier })
    const stored = await db.pools.migration.query<{ codeHash: string }>(
      `SELECT code_hash AS "codeHash" FROM portal_otp_codes
       WHERE provider_key_hash = $1 ORDER BY created_at DESC LIMIT 1`,
      [hmacHex(env.SESSION_PEPPER, `portal:${portalIdentifier}`)],
    )
    const code = await recoverOtpCode(stored.rows[0]!.codeHash, env.SESSION_PEPPER)
    await postJson(app, jar, '/api/v1/portal/auth/otp/verify', { identifier: portalIdentifier, code })

    const forgedPatient = '11111111-2222-3333-4444-555555555555'
    const response = await getJson(app, jar, `/api/v1/portal/me?patientId=${forgedPatient}`)
    expect(response.statusCode).toBe(200)
    const patients = response.json().patients as Array<{ patientId: string }>
    expect(patients.map((item) => item.patientId)).toEqual([patientId])
    expect(patients.map((item) => item.patientId)).not.toContain(forgedPatient)

    const csrf = await csrfToken(app, jar)
    expect(csrf).toBeTruthy()
  })
})
