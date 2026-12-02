import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import {
  buildTestApp,
  CookieJar,
  createPasswordUser,
  createTenant,
  csrfToken,
  deleteJson,
  getJson,
  postJson,
} from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'

const doctorIdentifier = 'doctor.authflow@synthetic.example'
const password = 'Synthetic-Password-2026!'

let db: TestDatabase
let app: FastifyInstance
let tenantId: string
let otherTenantId: string
let userId: string

beforeAll(async () => {
  db = await startTestDatabase()
  tenantId = await createTenant(db.pools, 'auth-flow-a')
  otherTenantId = await createTenant(db.pools, 'auth-flow-b')
  const created = await createPasswordUser(db.pools, {
    identifier: doctorIdentifier,
    password,
    fullName: 'Synthetic Doctor',
    roleName: 'doctor',
    tenantId,
  })
  userId = created.userId
  app = await buildTestApp(db.pools, { LOGIN_MAX_ATTEMPTS: 20 })
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('staff authentication and tenant authorization', () => {
  it('rejects bad credentials generically and issues no session', async () => {
    const jar = new CookieJar()
    const response = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: doctorIdentifier,
      password: 'Wrong-Password-2026!',
    })
    expect(response.statusCode).toBe(401)
    expect(response.json().code).toBe('CREDENTIALS_INVALID')
    expect(response.json().message).toBe('بيانات الدخول غير صحيحة.')
    expect(jar.get('eyadaty_session')).toBeUndefined()
  })

  it('requires CSRF token for mutating requests', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: doctorIdentifier, password },
      headers: { 'content-type': 'application/json' },
    })
    expect(response.statusCode).toBe(403)
    expect(response.json().code).toBe('CSRF_INVALID')
  })

  it('logs in, stores only an opaque hashed session, and ignores tenant hints', async () => {
    const jar = new CookieJar()
    const response = await postJson(app, jar, '/api/v1/auth/login', { identifier: doctorIdentifier, password })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ok', scope: 'tenant_staff' })
    expect(response.body).not.toContain(password)
    const token = jar.get('eyadaty_session')
    expect(token).toBeTruthy()
    expect(response.headers['set-cookie']).toEqual(expect.arrayContaining([expect.stringContaining('HttpOnly')]))

    const stored = await db.pools.migration.query<{ tokenHash: string }>(
      'SELECT token_hash AS "tokenHash" FROM sessions ORDER BY created_at DESC LIMIT 1',
    )
    expect(stored.rows[0]?.tokenHash).not.toBe(token)

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: `eyadaty_session=${token}; x-tenant-id=${otherTenantId}` },
    })
    expect(me.statusCode).toBe(200)
    const body = me.json()
    expect(body.user.id).toBe(userId)
    expect(body.memberships).toHaveLength(1)
    expect(body.memberships[0].tenantId).toBe(tenantId)
    expect(body.activeTenantId).toBeNull()
  })

  it('rotates the CSRF token on session creation and exposes the replacement', async () => {
    const jar = new CookieJar()
    const beforeLogin = await csrfToken(app, jar)
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        cookie: jar.header(),
        origin: 'http://127.0.0.1:5173',
        'x-csrf-token': beforeLogin,
        'content-type': 'application/json',
        'user-agent': 'synthetic-test-agent',
      },
      payload: JSON.stringify({ identifier: doctorIdentifier, password }),
    })
    jar.capture(login)
    expect(login.statusCode).toBe(200)
    const rotated = login.headers['x-csrf-token']
    expect(typeof rotated).toBe('string')
    expect(rotated).not.toBe(beforeLogin)

    const selected = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/tenant',
      headers: {
        cookie: jar.header(),
        origin: 'http://127.0.0.1:5173',
        'x-csrf-token': rotated as string,
        'content-type': 'application/json',
        'user-agent': 'synthetic-test-agent',
      },
      payload: '{}',
    })
    expect(selected.statusCode).toBe(200)
    expect(selected.json()).toMatchObject({ tenantId })
  })

  it('blocks tenant context before selection and blocks forged tenant ids', async () => {
    const jar = new CookieJar()
    await postJson(app, jar, '/api/v1/auth/login', { identifier: doctorIdentifier, password })

    const beforeSelection = await getJson(app, jar, '/api/v1/tenant/context')
    expect(beforeSelection.statusCode).toBe(409)
    expect(beforeSelection.json().code).toBe('TENANT_NOT_SELECTED')

    const forged = await postJson(app, jar, '/api/v1/auth/tenant', { tenantId: otherTenantId })
    expect(forged.statusCode).toBe(403)
    expect(forged.json().code).toBe('TENANT_FORBIDDEN')

    const selected = await postJson(app, jar, '/api/v1/auth/tenant', { tenantId })
    expect(selected.statusCode).toBe(200)
    expect(selected.json()).toMatchObject({ tenantId, roleName: 'doctor' })

    const context = await getJson(app, jar, '/api/v1/tenant/context')
    expect(context.statusCode).toBe(200)
    expect(context.json()).toMatchObject({ tenantId })
    expect(context.json().permissions).toContain('tenant.patients.read')
  })

  it('honors explicit deny overrides and does not leak override-based access', async () => {
    await db.pools.migration.query(
      `INSERT INTO user_permission_overrides (tenant_id, user_id, permission_id, effect)
       SELECT $1, $2, permission_id, 'deny' FROM permissions WHERE code = 'tenant.patients.read'
       ON CONFLICT (tenant_id, user_id, permission_id) DO UPDATE SET effect = 'deny'`,
      [tenantId, userId],
    )
    const jar = new CookieJar()
    await postJson(app, jar, '/api/v1/auth/login', { identifier: doctorIdentifier, password })
    await postJson(app, jar, '/api/v1/auth/tenant', {})
    const denied = await getJson(app, jar, '/api/v1/tenant/context')
    expect(denied.statusCode).toBe(403)
    expect(denied.json().code).toBe('PERMISSION_DENIED')

    const permissions = await getJson(app, jar, '/api/v1/auth/me/permissions')
    expect(permissions.statusCode).toBe(200)
    expect(permissions.json().tenantPermissions).not.toContain('tenant.patients.read')

    await db.pools.migration.query(
      `DELETE FROM user_permission_overrides WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, userId],
    )
  })

  it('supports session listing, targeted revocation, logout-all, and expired sessions', async () => {
    const jar = new CookieJar()
    await postJson(app, jar, '/api/v1/auth/login', { identifier: doctorIdentifier, password })
    const sessions = await getJson(app, jar, '/api/v1/auth/sessions')
    expect(sessions.statusCode).toBe(200)
    const active = sessions.json().items.find((item: { status: string }) => item.status === 'active')
    expect(active).toBeDefined()
    expect(active.tokenHash).toBeUndefined()

    const revoked = await deleteJson(app, jar, `/api/v1/auth/sessions/${active.id}`)
    expect(revoked.statusCode).toBe(200)
    const meAfterRevoke = await getJson(app, jar, '/api/v1/auth/me')
    expect(meAfterRevoke.statusCode).toBe(401)

    const secondJar = new CookieJar()
    await postJson(app, secondJar, '/api/v1/auth/login', { identifier: doctorIdentifier, password })
    const logoutAll = await postJson(app, secondJar, '/api/v1/auth/logout-all', {})
    expect(logoutAll.statusCode).toBe(200)
    expect((await getJson(app, secondJar, '/api/v1/auth/me')).statusCode).toBe(401)

    const thirdJar = new CookieJar()
    await postJson(app, thirdJar, '/api/v1/auth/login', { identifier: doctorIdentifier, password })
    await db.pools.migration.query(
      'UPDATE sessions SET expires_at = now() - interval \'1 minute\' WHERE session_id = (SELECT session_id FROM sessions WHERE status = \'active\' ORDER BY created_at DESC LIMIT 1)',
    )
    const expired = await getJson(app, thirdJar, '/api/v1/auth/me')
    expect(expired.statusCode).toBe(401)
    expect(expired.json().code).toBe('SESSION_EXPIRED')
  })
})
