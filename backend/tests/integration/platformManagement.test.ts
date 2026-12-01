import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { bootstrapPlatformOwner } from '../../src/db/bootstrapOwner.js'
import { generateTotpCode } from '../../src/lib/totp.js'
import { syntheticPassword, testEnv } from '../config.js'
import {
  buildTestApp,
  CookieJar,
  createPasswordUser,
  getJson,
  patchJson,
  postJson,
} from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'
import { createSyntheticPlatformAdmin, withPlatformAdmin } from './platformContext.js'

const env = testEnv()
const ownerIdentifier = 'platform.owner@synthetic.example'
const ownerPassword = 'Owner-Password-2026!'
const tenantOwnerEmail = 'clinic.owner@synthetic.example'

let db: TestDatabase
let app: FastifyInstance
let ownerJar: CookieJar
let planId: string
let tenantId: string
let tenantSlug: string
let tenantUserId: string
let subscriptionId: string
let ownerAdminId: string

async function body(response: Awaited<ReturnType<FastifyInstance['inject']>>): Promise<Record<string, unknown>> {
  return response.json() as Record<string, unknown>
}

beforeAll(async () => {
  db = await startTestDatabase()
  app = await buildTestApp(db.pools, { LOGIN_MAX_ATTEMPTS: 20 })
  ownerJar = new CookieJar()

  const owner = await bootstrapPlatformOwner(db.pools.migration, env, {
    fullName: 'Synthetic Platform Owner',
    identifier: ownerIdentifier,
    password: ownerPassword,
    reason: 'Synthetic approved platform bootstrap',
  })
  const adminRow = await db.pools.migration.query<{ id: string }>(
    'SELECT platform_admin_id::text AS id FROM platform_admins WHERE user_id = $1',
    [owner.userId],
  )
  ownerAdminId = adminRow.rows[0]!.id

  const login = await postJson(app, ownerJar, '/api/v1/auth/login', {
    identifier: ownerIdentifier,
    password: ownerPassword,
  })
  expect(login.statusCode).toBe(200)
  const enrollment = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/enroll', {})
  expect(enrollment.statusCode).toBe(200)
  const activated = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/activate', {
    code: generateTotpCode((await body(enrollment)).secret as string),
  })
  expect(activated.statusCode).toBe(200)
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Phase 4 platform management', () => {
  it('requires a verified transaction admin context for SECURITY DEFINER writes', async () => {
    const otherAdminId = await createSyntheticPlatformAdmin(db.pools.migration, 'context-mismatch')
    const slug = `context-${randomUUID().slice(0, 8)}`
    const params = [
      `Synthetic Context ${slug}`,
      slug,
      'Asia/Riyadh',
      'SAR',
      'SA',
      otherAdminId,
      'Synthetic admin context regression',
    ]
    const sql = `SELECT app.platform_create_tenant_base($1, $2, $3, $4, $5, $6, $7)::text AS id`

    await expect(db.pools.migration.query(sql, params)).rejects.toThrow(/admin context/i)

    const context = await withPlatformAdmin(db.pools.migration, ownerAdminId, async (client) => {
      const row = await client.query<{ id: string }>('SELECT app.current_admin_id()::text AS id')
      expect(row.rows[0]!.id).toBe(ownerAdminId)
      await expect(client.query(sql, params)).rejects.toThrow(/admin context/i)
    })
    expect(context).toBeUndefined()
  })

  it('denies platform endpoints without a verified platform session', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/platform/dashboard' })
    expect(anonymous.statusCode).toBe(401)

    const staff = await createPasswordUser(db.pools, {
      identifier: 'staff.synthetic@example',
      password: syntheticPassword,
      fullName: 'Synthetic Staff',
    })
    expect(staff.userId).toBeTruthy()

    const staffJar = new CookieJar()
    const login = await postJson(app, staffJar, '/api/v1/auth/login', {
      identifier: 'staff.synthetic@example',
      password: syntheticPassword,
    })
    expect(login.statusCode).toBe(200)
    const blocked = await getJson(app, staffJar, '/api/v1/platform/dashboard')
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json().code).toBe('PLATFORM_FORBIDDEN')
  })

  it('creates, validates, updates, and lists plans without exposing mass-assigned fields', async () => {
    const invalid = await postJson(app, ownerJar, '/api/v1/platform/plans', {
      code: 'BASIC-MONTH',
      name: 'الباقة الأساسية',
      billingInterval: 'monthly',
      priceMinor: 9900,
      currencyCode: 'SAR',
      status: 'active',
    })
    expect(invalid.statusCode).toBe(400)
    expect(invalid.json().code).toBe('VALIDATION_ERROR')

    const created = await postJson(app, ownerJar, '/api/v1/platform/plans', {
      code: 'BASIC-MONTH',
      name: 'الباقة الأساسية',
      description: 'باقة synthetic للاختبار',
      billingInterval: 'monthly',
      priceMinor: 9900,
      currencyCode: 'SAR',
      trialDays: 14,
      features: ['patient-records', 'appointments'],
      limits: { doctors: 2, patients: 500 },
    })
    expect(created.statusCode).toBe(201)
    planId = (await body(created)).id as string
    expect(planId).toBeTruthy()
    expect((await body(created)).limits).toEqual({ doctors: 2, patients: 500 })

    const updated = await patchJson(app, ownerJar, `/api/v1/platform/plans/${planId}`, {
      priceMinor: 14900,
      features: ['patient-records', 'appointments', 'labs'],
    })
    expect(updated.statusCode).toBe(200)
    expect((await body(updated)).priceMinor).toBe(14900)

    const list = await getJson(app, ownerJar, '/api/v1/platform/plans?page=1&pageSize=10&search=BASIC')
    expect(list.statusCode).toBe(200)
    expect((await body(list)).total).toBe(1)
  })

  it('creates a tenant atomically, rejects duplicates, and records lifecycle history', async () => {
    tenantSlug = `synthetic-clinic-${Date.now()}`
    const created = await postJson(app, ownerJar, '/api/v1/platform/tenants', {
      displayName: 'عيادة synthetic',
      slug: tenantSlug,
      timezone: 'Asia/Riyadh',
      currencyCode: 'SAR',
      countryCode: 'SA',
      planId,
      reason: 'Synthetic approved tenant creation',
    })
    expect(created.statusCode).toBe(201)
    const tenant = await body(created)
    tenantId = tenant.id as string
    expect(tenant.status).toBe('trial')
    expect(tenant.subscriptionStatus).toBe('trial')
    expect(tenant.branchCount).toBe(1)
    expect(tenant.ownerCount).toBe(0)

    const duplicate = await postJson(app, ownerJar, '/api/v1/platform/tenants', {
      displayName: 'Duplicate synthetic clinic',
      slug: tenantSlug,
      timezone: 'Asia/Riyadh',
      currencyCode: 'SAR',
      planId,
      reason: 'Synthetic duplicate attempt',
    })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().code).toBe('TENANT_CONFLICT')

    const details = await db.pools.migration.query<{ total: string }>(
      'SELECT count(*)::text AS total FROM branches WHERE tenant_id = $1',
      [tenantId],
    )
    expect(details.rows[0]?.total).toBe('1')

    const invalid = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/status`, {
      status: 'active',
      reason: 'short',
    })
    expect(invalid.statusCode).toBe(400)

    const suspended = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/status`, {
      status: 'suspended',
      reason: 'Synthetic tenant suspension for review',
    })
    expect(suspended.statusCode).toBe(200)
    expect((await body(suspended)).status).toBe('suspended')

    const duplicateSuspend = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/status`, {
      status: 'suspended',
      reason: 'Synthetic duplicate suspension attempt',
    })
    expect(duplicateSuspend.statusCode).toBe(409)
    expect(duplicateSuspend.json().code).toBe('INVALID_TENANT_TRANSITION')

    const reactivated = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/status`, {
      status: 'active',
      reason: 'Synthetic reactivation after review',
    })
    expect(reactivated.statusCode).toBe(200)
    expect((await body(reactivated)).status).toBe('active')

    const history = await db.pools.migration.query<{ toStatus: string }>(
      `SELECT to_status AS "toStatus" FROM tenant_status_history WHERE tenant_id = $1 ORDER BY created_at`,
      [tenantId],
    )
    expect(history.rows.map((row) => row.toStatus)).toEqual(['trial', 'suspended', 'active'])
  })

  it('toggles the owner-clinician flag only from the platform with a complete audit record', async () => {
    const initial = await getJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}`)
    expect(initial.statusCode).toBe(200)
    expect((await body(initial)).ownerClinician).toBe(false)

    const invalidReason = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/owner-clinician`, {
      enabled: true,
      reason: 'short',
    })
    expect(invalidReason.statusCode).toBe(400)
    expect(invalidReason.json().code).toBe('VALIDATION_ERROR')

    await createPasswordUser(db.pools, {
      identifier: 'nonplatform.auditor@synthetic.example',
      password: syntheticPassword,
      fullName: 'Synthetic Non-Platform Auditor',
    })
    const nonPlatformJar = new CookieJar()
    const nonPlatformLogin = await postJson(app, nonPlatformJar, '/api/v1/auth/login', {
      identifier: 'nonplatform.auditor@synthetic.example',
      password: syntheticPassword,
    })
    expect(nonPlatformLogin.statusCode).toBe(200)
    const forbidden = await postJson(app, nonPlatformJar, `/api/v1/platform/tenants/${tenantId}/owner-clinician`, {
      enabled: true,
      reason: 'Synthetic unauthorized owner clinician attempt',
    })
    expect(forbidden.statusCode).toBe(403)
    expect(forbidden.json().code).toBe('PLATFORM_FORBIDDEN')

    const enabled = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/owner-clinician`, {
      enabled: true,
      reason: 'Synthetic approved owner clinician enablement',
    })
    expect(enabled.statusCode).toBe(200)
    expect((await body(enabled)).ownerClinician).toBe(true)

    const disabled = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/owner-clinician`, {
      enabled: false,
      reason: 'Synthetic approved owner clinician revocation',
    })
    expect(disabled.statusCode).toBe(200)
    expect((await body(disabled)).ownerClinician).toBe(false)

    const audit = await db.pools.migration.query<{
      action: string
      reason: string
      adminId: string
      beforeJson: Record<string, unknown>
      afterJson: Record<string, unknown>
      createdAt: Date
    }>(
      `SELECT action, reason, admin_id::text AS "adminId", before_json AS "beforeJson",
              after_json AS "afterJson", created_at AS "createdAt"
       FROM platform_audit_logs
       WHERE target_type = 'tenant' AND target_id = $1
         AND action IN ('owner_clinician_enabled', 'owner_clinician_disabled')
       ORDER BY created_at`,
      [tenantId],
    )
    expect(audit.rows).toHaveLength(2)
    expect(audit.rows.map((row) => row.action)).toEqual(['owner_clinician_enabled', 'owner_clinician_disabled'])
    expect(audit.rows[0]!.adminId).toBe(ownerAdminId)
    expect(audit.rows[0]!.reason).toBe('Synthetic approved owner clinician enablement')
    expect(audit.rows[0]!.beforeJson).toMatchObject({ ownerClinicianEnabled: false })
    expect(audit.rows[0]!.afterJson).toMatchObject({ ownerClinicianEnabled: true })
    expect(audit.rows[0]!.afterJson.changedAt).toBeTruthy()
    expect(audit.rows[0]!.createdAt).toBeInstanceOf(Date)
    expect(audit.rows[1]!.beforeJson).toMatchObject({ ownerClinicianEnabled: true })
    expect(audit.rows[1]!.afterJson).toMatchObject({ ownerClinicianEnabled: false })

    const roleGrants = await db.pools.migration.query<{ total: string }>(
      `SELECT count(*)::text AS total
       FROM role_permissions rp
       JOIN roles r ON r.role_id = rp.role_id AND r.scope = 'tenant' AND r.name = 'tenant_owner'
       JOIN permissions p ON p.permission_id = rp.permission_id
       WHERE p.code IN ('tenant.prescriptions.sign', 'tenant.labs.order')`,
    )
    expect(roleGrants.rows[0]?.total).toBe('0')
  })

  it('provisions a clinic owner without secrets and activates only with a valid one-time token', async () => {
    const provisioned = await postJson(app, ownerJar, '/api/v1/platform/owners', {
      tenantId,
      fullName: 'مالك العيادة التجريبي',
      email: tenantOwnerEmail,
      reason: 'Synthetic approved clinic owner provisioning',
    })
    expect(provisioned.statusCode).toBe(201)
    const invitation = await body(provisioned)
    tenantUserId = invitation.userId as string
    const token = invitation.activationToken as string
    expect(token).toBeTruthy()
    expect(JSON.stringify(invitation)).not.toContain('passwordHash')
    expect(JSON.stringify(invitation)).not.toContain('mfaSecret')
    expect(JSON.stringify(invitation)).not.toContain('recoveryCodes')

    const stored = await db.pools.migration.query<{ tokenHash: string; passwordHash: string | null }>(
      `SELECT a.token_hash AS "tokenHash", i.password_hash AS "passwordHash"
       FROM account_activations a
       LEFT JOIN identities i ON i.user_id = a.user_id AND i.provider = 'password'
       WHERE a.user_id = $1`,
      [tenantUserId],
    )
    expect(stored.rows[0]?.tokenHash).not.toBe(token)
    expect(stored.rows[0]?.passwordHash).toBeNull()

    const duplicate = await postJson(app, ownerJar, '/api/v1/platform/owners', {
      tenantId,
      fullName: 'Duplicate owner',
      email: tenantOwnerEmail,
      reason: 'Synthetic duplicate owner attempt',
    })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().code).toBe('OWNER_CONFLICT')

    const badToken = await postJson(app, new CookieJar(), '/api/v1/platform/owners/activate', {
      token: 'invalid-token-with-at-least-twenty-chars',
      password: syntheticPassword,
    })
    expect(badToken.statusCode).toBe(401)

    const weakPassword = await postJson(app, new CookieJar(), '/api/v1/platform/owners/activate', {
      token,
      password: 'weakpassword',
    })
    expect(weakPassword.statusCode).toBe(400)
    expect(weakPassword.json().code).toBe('PASSWORD_POLICY')

    const activated = await postJson(app, new CookieJar(), '/api/v1/platform/owners/activate', {
      token,
      password: syntheticPassword,
    })
    expect(activated.statusCode).toBe(200)
    expect((await body(activated)).tenantId).toBe(tenantId)

    const membership = await db.pools.migration.query<{ status: string }>(
      `SELECT m.status FROM tenant_memberships m
       JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant' AND r.name = 'tenant_owner'
       WHERE m.user_id = $1 AND m.tenant_id = $2`,
      [tenantUserId, tenantId],
    )
    expect(membership.rows[0]?.status).toBe('active')

    const replay = await postJson(app, new CookieJar(), '/api/v1/platform/owners/activate', {
      token,
      password: syntheticPassword,
    })
    expect(replay.statusCode).toBe(401)

    const ownerLoginJar = new CookieJar()
    const login = await postJson(app, ownerLoginJar, '/api/v1/auth/login', {
      identifier: tenantOwnerEmail,
      password: syntheticPassword,
    })
    expect(login.statusCode).toBe(200)
    expect((await body(login)).scope).toBe('tenant_staff')
    const me = await getJson(app, ownerLoginJar, '/api/v1/auth/me')
    expect((await body(me)).memberships).toEqual(
      expect.arrayContaining([expect.objectContaining({ tenantId, roleName: 'tenant_owner' })]),
    )
  })

  it('assigns, transitions, expires, and records subscription history without payment data', async () => {
    const assigned = await postJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/subscriptions`, {
      planId,
      status: 'active',
      expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      reason: 'Synthetic active subscription assignment',
    })
    expect(assigned.statusCode).toBe(201)
    subscriptionId = (await body(assigned)).id as string
    expect((await body(assigned)).status).toBe('active')

    const list = await getJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/subscriptions`)
    expect(list.statusCode).toBe(200)
    expect((await body(list)).total).toBe(2)
    expect(JSON.stringify(await body(list))).not.toContain('payment')

    const invalid = await postJson(app, ownerJar, `/api/v1/platform/subscriptions/${subscriptionId}/status`, {
      status: 'expired',
      reason: 'Synthetic premature expiry attempt',
    })
    expect(invalid.statusCode).toBe(409)
    expect(invalid.json().code).toBe('SUBSCRIPTION_NOT_EXPIRED')

    await db.pools.migration.query(
      `UPDATE tenant_subscriptions
        SET starts_at = now() - interval '60 days', expires_at = now() - interval '1 day'
        WHERE subscription_id = $1`,
      [subscriptionId],
    )
    const derived = await getJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/subscriptions`)
    expect((await (derived.json() as { items: Array<{ id: string; status: string }> }).items.find((item) => item.id === subscriptionId))?.status).toBe('expired')

    const expired = await postJson(app, ownerJar, `/api/v1/platform/subscriptions/${subscriptionId}/status`, {
      status: 'expired',
      reason: 'Synthetic confirmed subscription expiry',
    })
    expect(expired.statusCode).toBe(200)
    expect((await body(expired)).status).toBe('expired')

    const badTransition = await postJson(app, ownerJar, `/api/v1/platform/subscriptions/${subscriptionId}/status`, {
      status: 'active',
      reason: 'Synthetic invalid reactivation attempt',
    })
    expect(badTransition.statusCode).toBe(409)
    expect(badTransition.json().code).toBe('INVALID_SUBSCRIPTION_TRANSITION')

    const history = await getJson(app, ownerJar, `/api/v1/platform/tenants/${tenantId}/subscriptions/history`)
    expect(history.statusCode).toBe(200)
    const actions = ((await body(history)).items as Array<{ action: string }>).map((item) => item.action)
    expect(actions).toContain('subscription_created')
    expect(actions).toContain('subscription_status_changed')
    expect(actions).toContain('subscription_replaced')

    const appendOnly = await db.pools.migration.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM subscription_history
       WHERE subscription_id = $1 AND action = 'subscription_status_changed'`,
      [subscriptionId],
    )
    expect(appendOnly.rows[0]?.total).toBe('1')
  })

  it('lists accounts without secrets, suspends tenant users, and protects the critical owner', async () => {
    const staff = await createPasswordUser(db.pools, {
      identifier: 'clinic.staff@synthetic.example',
      password: syntheticPassword,
      fullName: 'Synthetic Clinic Staff',
      roleName: 'nurse',
      tenantId,
    })
    const staffJar = new CookieJar()
    const login = await postJson(app, staffJar, '/api/v1/auth/login', {
      identifier: 'clinic.staff@synthetic.example',
      password: syntheticPassword,
    })
    expect(login.statusCode).toBe(200)

    const users = await getJson(app, ownerJar, '/api/v1/platform/users?page=1&pageSize=20&scope=tenant')
    expect(users.statusCode).toBe(200)
    const usersBody = await body(users)
    expect(usersBody.total).toBeGreaterThanOrEqual(2)
    const userJson = JSON.stringify(usersBody)
    expect(userJson).not.toContain('passwordHash')
    expect(userJson).not.toContain('tokenHash')
    expect(userJson).not.toContain('mfaSecret')
    expect(userJson).not.toContain('recoveryCode')

    const suspended = await postJson(app, ownerJar, `/api/v1/platform/users/${staff.userId}/status`, {
      status: 'suspended',
      reason: 'Synthetic staff account suspension',
    })
    expect(suspended.statusCode).toBe(200)
    expect((await body(suspended)).status).toBe('suspended')

    const revoked = await getJson(app, staffJar, '/api/v1/auth/me')
    expect(revoked.statusCode).toBe(401)

    const meBody = await body(await getJson(app, ownerJar, '/api/v1/auth/me'))
    const meUser = meBody.user as { id: string }
    const ownerSuspension = await postJson(app, ownerJar, `/api/v1/platform/users/${meUser.id}/status`, {
      status: 'suspended',
      reason: 'Synthetic self-suspension attempt',
    })
    expect(ownerSuspension.statusCode).toBe(409)
    expect(ownerSuspension.json().code).toBe('USER_STATUS_FORBIDDEN')
  })

  it('exposes database-derived dashboard metrics and a platform audit trail only', async () => {
    const dashboard = await getJson(app, ownerJar, '/api/v1/platform/dashboard')
    expect(dashboard.statusCode).toBe(200)
    const metrics = (await body(dashboard)).metrics as Record<string, number>
    expect(metrics.totalClinics).toBeGreaterThanOrEqual(1)
    expect(metrics.activeClinics).toBeGreaterThanOrEqual(1)
    expect(metrics.newClinicsLast30Days).toBeGreaterThanOrEqual(1)
    const dashboardJson = JSON.stringify(await body(dashboard))
    expect(dashboardJson).not.toContain('patient')
    expect(dashboardJson).not.toContain('revenue')

    const audit = await getJson(app, ownerJar, '/api/v1/platform/audit?page=1&pageSize=50')
    expect(audit.statusCode).toBe(200)
    const auditBody = await body(audit)
    const actions = (auditBody.items as Array<{ action: string; actorName: string }>).map((item) => item.action)
    expect(actions).toEqual(expect.arrayContaining([
      'tenant_created',
      'tenant_suspended',
      'tenant_activated',
      'tenant_owner_provisioned',
      'tenant_owner_activated',
      'subscription_created',
      'subscription_status_changed',
      'account_suspended',
    ]))
    expect(JSON.stringify(auditBody)).not.toContain('beforeJson')
    expect(JSON.stringify(auditBody)).not.toContain('afterJson')
  })

  it('checks the authenticated admin role rather than granting every platform permission', async () => {
    const limited = await createPasswordUser(db.pools, {
      identifier: 'limited.superadmin@synthetic.example',
      password: syntheticPassword,
      fullName: 'Limited Super Admin',
    })
    await db.pools.migration.query(
      `INSERT INTO platform_admins (user_id, status, grant_reason, granted_by_admin_id, mfa_required, role_name)
       VALUES ($1, 'active', $2, $3, false, 'platform_super_admin')`,
      [limited.userId, 'Synthetic restricted super admin', ownerAdminId],
    )
    await db.pools.migration.query(
      `DELETE FROM role_permissions
        WHERE role_id = (SELECT role_id FROM roles WHERE scope = 'platform' AND name = 'platform_super_admin')
          AND permission_id = (SELECT permission_id FROM permissions WHERE code = 'platform.tenants.manage')`,
    )

    const jar = new CookieJar()
    const login = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: 'limited.superadmin@synthetic.example',
      password: syntheticPassword,
    })
    expect(login.statusCode).toBe(200)
    const dashboard = await getJson(app, jar, '/api/v1/platform/dashboard')
    expect(dashboard.statusCode).toBe(200)
    const createTenant = await postJson(app, jar, '/api/v1/platform/tenants', {
      displayName: 'Unauthorized tenant',
      slug: `unauthorized-${Date.now()}`,
      currencyCode: 'SAR',
      planId,
      reason: 'Synthetic unauthorized attempt',
    })
    expect(createTenant.statusCode).toBe(403)
    expect(createTenant.json().code).toBe('PERMISSION_DENIED')
  })
})
