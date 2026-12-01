import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withTenantTransaction } from '../../src/db/client.js'
import { generateTotpCode } from '../../src/lib/totp.js'
import { syntheticPassword } from '../config.js'
import { buildTestApp, CookieJar, createPasswordUser, csrfToken, getJson, patchJson, postJson } from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'
import { createTenantWithSyntheticAdmin } from './platformContext.js'

const ownerEmail = 'phase5.owner@synthetic.example'
const receptionistEmail = 'phase5.receptionist@synthetic.example'
const nurseEmail = 'phase5.nurse@synthetic.example'
const accountantEmail = 'phase5.accountant@synthetic.example'

let db: TestDatabase
let app: FastifyInstance
let ownerJar: CookieJar
let ownerUserId: string
let ownerMembershipId: string
let planId: string
let tenantId: string
let tenantBId: string
let mainBranchId: string
let branchId: string
let departmentId: string
let receptionistMembershipId: string
let nurseMembershipId: string

type SettingsBody = {
  profile: { slug?: string; displayName?: string; countryCode?: string | null }
  contact: { email?: string | null; phone?: string | null; city?: string; brandColor?: string } | null
  workingHours: unknown[]
  preferences: Record<string, unknown>
}
type AuthMeBody = { permissions: { tenantPermissions: string[] } }

async function body(response: Awaited<ReturnType<FastifyInstance['inject']>>): Promise<Record<string, unknown>> {
  return response.json() as Record<string, unknown>
}

async function deleteJsonBody(
  jar: CookieJar,
  url: string,
  payload: unknown,
): Promise<Awaited<ReturnType<FastifyInstance['inject']>>> {
  const token = await csrfToken(app, jar)
  return app.inject({
    method: 'DELETE',
    url,
    headers: {
      cookie: jar.header(),
      origin: 'http://127.0.0.1:5173',
      'x-csrf-token': token,
      'content-type': 'application/json',
      'user-agent': 'synthetic-test-agent',
    },
    payload: JSON.stringify(payload),
  })
}

async function createTenantFixture(slug: string): Promise<string> {
  const createdTenantId = await createTenantWithSyntheticAdmin(db.pools.migration, {
    slug,
    displayName: `Synthetic Phase5 ${slug}`,
    reason: 'Synthetic Phase5 tenant creation',
  })
  await db.pools.migration.query(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, expires_at, reason)
     VALUES ($1, $2, 'trial', now() + interval '30 days', 'Synthetic Phase5 trial subscription')`,
    [createdTenantId, planId],
  )
  return createdTenantId
}

async function activateInvitation(response: Awaited<ReturnType<FastifyInstance['inject']>>): Promise<string> {
  const token = (await body(response)).activationToken as string
  expect(token).toBeTruthy()
  const activated = await postJson(app, new CookieJar(), '/api/v1/tenant/staff/invitations/activate', {
    token,
    password: syntheticPassword,
  })
  expect(activated.statusCode).toBe(200)
  return (await body(activated)).userId as string
}

async function loginStaff(email: string, tenant = tenantId): Promise<CookieJar> {
  const jar = new CookieJar()
  const login = await postJson(app, jar, '/api/v1/auth/login', { identifier: email, password: syntheticPassword })
  expect(login.statusCode).toBe(200)
  const selected = await postJson(app, jar, '/api/v1/auth/tenant', { tenantId: tenant })
  expect(selected.statusCode).toBe(200)
  return jar
}

beforeAll(async () => {
  db = await startTestDatabase()
  app = await buildTestApp(db.pools, { LOGIN_MAX_ATTEMPTS: 20 })

  const plan = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO subscription_plans (
       code, name, billing_interval, price_minor, currency_code, trial_days, features_json, limits_json, status
     ) VALUES ('phase5-clinic-plan', 'Synthetic Phase5 Clinic Plan', 'monthly', 0, 'SAR', 30,
               '[]'::jsonb, '{"branches":5,"staff":8,"doctors":4,"patients":100}'::jsonb, 'active')
     RETURNING plan_id::text AS id`,
  )
  planId = plan.rows[0]!.id

  tenantId = await createTenantFixture(`phase5-clinic-${Date.now()}`)
  tenantBId = await createTenantFixture(`phase5-clinic-other-${Date.now()}`)

  const owner = await createPasswordUser(db.pools, {
    identifier: ownerEmail,
    password: syntheticPassword,
    fullName: 'Synthetic Phase5 Owner',
    roleName: 'tenant_owner',
    tenantId,
  })
  ownerUserId = owner.userId
  ownerMembershipId = owner.membershipId!
  await db.pools.migration.query(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status)
     VALUES ($1, $2, (SELECT role_id FROM roles WHERE scope = 'tenant' AND name = 'tenant_owner'), 'active')`,
    [tenantBId, ownerUserId],
  )

  ownerJar = new CookieJar()
  const login = await postJson(app, ownerJar, '/api/v1/auth/login', {
    identifier: ownerEmail,
    password: syntheticPassword,
  })
  expect(login.statusCode).toBe(200)
  const enrollment = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/enroll', {})
  expect(enrollment.statusCode).toBe(200)
  const activated = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/activate', {
    code: generateTotpCode((await body(enrollment)).secret as string),
  })
  expect(activated.statusCode).toBe(200)
  const selected = await postJson(app, ownerJar, '/api/v1/auth/tenant', { tenantId })
  expect(selected.statusCode).toBe(200)
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Phase 5 tenant clinic management', () => {
  it('requires a verified tenant session for every clinic endpoint', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/tenant/settings' })
    expect(anonymous.statusCode).toBe(401)

    await createPasswordUser(db.pools, {
      identifier: 'phase5.unselected@synthetic.example',
      password: syntheticPassword,
      fullName: 'Synthetic Unselected Staff',
    })
    const unselectedJar = new CookieJar()
    const login = await postJson(app, unselectedJar, '/api/v1/auth/login', {
      identifier: 'phase5.unselected@synthetic.example',
      password: syntheticPassword,
    })
    expect(login.statusCode).toBe(200)
    const blocked = await getJson(app, unselectedJar, '/api/v1/tenant/branches')
    expect(blocked.statusCode).toBe(409)
    expect(blocked.json().code).toBe('TENANT_NOT_SELECTED')
  })

  it('reads and edits only permitted clinic profile and setting fields with audit', async () => {
    const initial = await getJson(app, ownerJar, '/api/v1/tenant/settings')
    expect(initial.statusCode).toBe(200)
    const initialBody = (await body(initial)) as SettingsBody
    expect(initialBody.profile.slug).toBeTruthy()

    const massAssignment = await patchJson(app, ownerJar, '/api/v1/tenant/settings', {
      status: 'active',
      reason: 'Synthetic rejected platform field mutation',
    })
    expect(massAssignment.statusCode).toBe(400)
    expect(massAssignment.json().code).toBe('VALIDATION_ERROR')

    const updated = await patchJson(app, ownerJar, '/api/v1/tenant/settings', {
      displayName: 'عيادة synthetic المحدثة',
      contact: {
        contactName: 'Synthetic Contact',
        email: 'contact@synthetic.example',
        phone: '+966500000099',
        addressLine1: 'Synthetic Street 1',
        city: 'الرياض',
        countryCode: 'SA',
        logoUrl: 'https://synthetic.example/logo.png',
        brandColor: '#115522',
      },
      workingHours: [
        { day: 'sunday', open: '09:00', close: '17:00', closed: false },
        { day: 'monday', open: '09:00', close: '17:00', closed: false },
      ],
      preferences: { slotMinutes: 20, bookingWindowDays: 30, defaultLocale: 'ar' },
      reason: 'Synthetic approved clinic settings update',
    })
    expect(updated.statusCode).toBe(200)
    const stored = (await body(updated)) as SettingsBody
    expect(stored.profile.displayName).toBe('عيادة synthetic المحدثة')
    expect(stored.contact?.brandColor).toBe('#115522')
    expect(stored.workingHours).toHaveLength(2)
    expect(stored.preferences.slotMinutes).toBe(20)

    const tenantRow = await db.pools.migration.query<{ status: string; slug: string }>(
      'SELECT status, slug FROM tenants WHERE tenant_id = $1',
      [tenantId],
    )
    expect(tenantRow.rows[0]?.status).toBe('trial')
    expect(tenantRow.rows[0]?.slug).toBeTruthy()

    const audit = await db.pools.migration.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE tenant_id = $1 AND action = 'clinic_settings_updated'`,
      [tenantId],
    )
    expect(audit.rows).toHaveLength(1)
  })

  it('preserves omitted fields, clears explicit nulls, and accepts empty hours/preferences', async () => {
    const before = (await body(await getJson(app, ownerJar, '/api/v1/tenant/settings'))) as SettingsBody

    const noOp = await patchJson(app, ownerJar, '/api/v1/tenant/settings', {
      reason: 'Synthetic reason-only settings no-op',
    })
    expect(noOp.statusCode).toBe(200)
    const afterNoOp = (await body(noOp)) as SettingsBody
    expect(afterNoOp.contact?.email).toBe(before.contact?.email)

    const cleared = await patchJson(app, ownerJar, '/api/v1/tenant/settings', {
      contact: { email: null, phone: null },
      workingHours: [],
      preferences: {},
      reason: 'Synthetic explicit null and empty collection update',
    })
    expect(cleared.statusCode).toBe(200)
    const afterPartial = (await body(cleared)) as SettingsBody
    expect(afterPartial.contact?.email ?? null).toBeNull()
    expect(afterPartial.contact?.phone ?? null).toBeNull()
    expect(afterPartial.contact?.city).toBe(before.contact?.city)
    expect(afterPartial.workingHours).toEqual([])
    expect(afterPartial.preferences).toEqual({})

    const clearedContact = await patchJson(app, ownerJar, '/api/v1/tenant/settings', {
      contact: null,
      countryCode: null,
      reason: 'Synthetic explicit null contact and country update',
    })
    expect(clearedContact.statusCode).toBe(200)
    const afterClear = (await body(clearedContact)) as SettingsBody
    expect(afterClear.contact).toBeNull()
    expect(afterClear.profile.countryCode).toBeNull()
  })

  it('resolves owner clinical permissions only while the platform flag is enabled', async () => {
    const clinicalPermissions = [
      'tenant.encounters.create',
      'tenant.encounters.sign',
      'tenant.diagnoses.manage',
      'tenant.prescriptions.sign',
      'tenant.labs.order',
    ]
    const before = await getJson(app, ownerJar, '/api/v1/auth/me')
    expect(before.statusCode).toBe(200)
    const beforeMe = (await body(before)) as AuthMeBody
    expect(beforeMe.permissions.tenantPermissions).not.toEqual(
      expect.arrayContaining(clinicalPermissions),
    )

    const roleGrants = await db.pools.migration.query<{ total: string }>(
      `SELECT count(*)::text AS total
       FROM role_permissions rp
       JOIN roles r ON r.role_id = rp.role_id AND r.scope = 'tenant' AND r.name = 'tenant_owner'
       JOIN permissions p ON p.permission_id = rp.permission_id
       WHERE p.code = ANY($1::text[])`,
      [clinicalPermissions],
    )
    expect(roleGrants.rows[0]?.total).toBe('0')

    await db.pools.migration.query('UPDATE tenants SET owner_clinician_enabled = true WHERE tenant_id = $1', [tenantId])
    const enabled = await getJson(app, ownerJar, '/api/v1/auth/me')
    expect(enabled.statusCode).toBe(200)
    const enabledMe = (await body(enabled)) as AuthMeBody
    expect(enabledMe.permissions.tenantPermissions).toEqual(expect.arrayContaining(clinicalPermissions))

    await db.pools.migration.query('UPDATE tenants SET owner_clinician_enabled = false WHERE tenant_id = $1', [tenantId])
    const disabled = await getJson(app, ownerJar, '/api/v1/auth/me')
    const disabledMe = (await body(disabled)) as AuthMeBody
    expect(disabledMe.permissions.tenantPermissions).not.toEqual(
      expect.arrayContaining(clinicalPermissions),
    )
  })

  it('creates branches with unique identifiers and enforces valid transitions and main-branch protection', async () => {
    const listed = await getJson(app, ownerJar, '/api/v1/tenant/branches?pageSize=100')
    expect(listed.statusCode).toBe(200)
    const branches = (await body(listed)).items as Array<Record<string, unknown>>
    const mainBranch = branches.find((item) => item.isMain)
    expect(mainBranch?.code).toBe('MAIN')
    mainBranchId = mainBranch!.id as string

    const created = await postJson(app, ownerJar, '/api/v1/tenant/branches', {
      name: 'فرع synthetic العليا',
      code: 'SYN-OLAYA',
      address: 'Synthetic Address',
      phone: '+966500000001',
      reason: 'Synthetic branch creation for Phase5',
    })
    expect(created.statusCode).toBe(201)
    branchId = (await body(created)).id as string

    const duplicate = await postJson(app, ownerJar, '/api/v1/tenant/branches', {
      name: 'فرع synthetic مختلف',
      code: 'syn-olaya',
      reason: 'Synthetic duplicate branch identifier attempt',
    })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().code).toBe('BRANCH_CONFLICT')

    const sameStatus = await postJson(app, ownerJar, `/api/v1/tenant/branches/${branchId}/status`, {
      status: 'active',
      reason: 'Synthetic invalid branch transition attempt',
    })
    expect(sameStatus.statusCode).toBe(409)
    expect(sameStatus.json().code).toBe('INVALID_BRANCH_TRANSITION')

    const closeMain = await postJson(app, ownerJar, `/api/v1/tenant/branches/${mainBranchId}/status`, {
      status: 'closed',
      reason: 'Synthetic protected main branch attempt',
    })
    expect(closeMain.statusCode).toBe(409)
    expect(closeMain.json().code).toBe('MAIN_BRANCH_PROTECTED')

    const closed = await postJson(app, ownerJar, `/api/v1/tenant/branches/${branchId}/status`, {
      status: 'closed',
      reason: 'Synthetic branch deactivation',
    })
    expect(closed.statusCode).toBe(200)
    expect((await body(closed)).status).toBe('closed')

    const reactivated = await postJson(app, ownerJar, `/api/v1/tenant/branches/${branchId}/status`, {
      status: 'active',
      reason: 'Synthetic branch reactivation',
    })
    expect(reactivated.statusCode).toBe(200)
    expect((await body(reactivated)).status).toBe('active')
  })

  it('creates, associates, and deactivates departments without invalid references or duplicates', async () => {
    const invalidBranch = await postJson(app, ownerJar, '/api/v1/tenant/departments', {
      name: 'قسم غير صالح',
      branchId: randomUUID(),
      reason: 'Synthetic invalid department reference attempt',
    })
    expect(invalidBranch.statusCode).toBe(400)
    expect(invalidBranch.json().code).toBe('INVALID_BRANCH_REFERENCE')

    const created = await postJson(app, ownerJar, '/api/v1/tenant/departments', {
      name: 'قسم synthetic الباطنة',
      branchId: mainBranchId,
      description: 'Synthetic internal medicine department',
      reason: 'Synthetic department creation',
    })
    expect(created.statusCode).toBe(201)
    departmentId = (await body(created)).id as string

    const duplicate = await postJson(app, ownerJar, '/api/v1/tenant/departments', {
      name: 'قسم synthetic الباطنة',
      branchId: mainBranchId,
      reason: 'Synthetic duplicate department attempt',
    })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().code).toBe('DEPARTMENT_CONFLICT')

    const assigned = await postJson(app, ownerJar, `/api/v1/tenant/branches/${branchId}/departments`, {
      id: departmentId,
      reason: 'Synthetic department assignment to branch',
    })
    expect(assigned.statusCode).toBe(200)
    expect((await body(assigned)).branchId).toBe(branchId)

    const branchDetail = await getJson(app, ownerJar, `/api/v1/tenant/branches/${branchId}`)
    expect(branchDetail.statusCode).toBe(200)
    expect((await body(branchDetail)).departments).toHaveLength(1)

    const closed = await postJson(app, ownerJar, `/api/v1/tenant/departments/${departmentId}/status`, {
      status: 'closed',
      reason: 'Synthetic department deactivation',
    })
    expect(closed.statusCode).toBe(200)

    const reactivated = await postJson(app, ownerJar, `/api/v1/tenant/departments/${departmentId}/status`, {
      status: 'active',
      reason: 'Synthetic department reactivation',
    })
    expect(reactivated.statusCode).toBe(200)
  })

  it('invites and activates staff with one-time tokens and no exposed secrets', async () => {
    const invited = await postJson(app, ownerJar, '/api/v1/tenant/staff/invitations', {
      fullName: 'Synthetic Receptionist',
      email: receptionistEmail,
      role: 'receptionist',
      branchId,
      departmentId,
      jobTitle: 'Reception Lead',
      reason: 'Synthetic staff invitation',
    })
    expect(invited.statusCode).toBe(201)
    const invitation = await body(invited)
    const token = invitation.activationToken as string
    expect(token).toBeTruthy()
    expect(JSON.stringify(invitation)).not.toContain('passwordHash')
    expect(JSON.stringify(invitation)).not.toContain('mfaSecret')
    expect(JSON.stringify(invitation)).not.toContain('recoveryCodes')

    const stored = await db.pools.migration.query<{ tokenHash: string; passwordHash: string | null }>(
      `SELECT a.token_hash AS "tokenHash", i.password_hash AS "passwordHash"
         FROM account_activations a
         LEFT JOIN identities i ON i.user_id = a.user_id AND i.provider = 'password'
        WHERE a.token_hash IS NOT NULL AND a.tenant_id = $1 AND a.user_id = $2`,
      [tenantId, invitation.userId],
    )
    expect(stored.rows[0]?.tokenHash).not.toBe(token)
    expect(stored.rows[0]?.passwordHash).toBeNull()

    const weak = await postJson(app, new CookieJar(), '/api/v1/tenant/staff/invitations/activate', {
      token,
      password: 'weakpassword',
    })
    expect(weak.statusCode).toBe(400)
    expect(weak.json().code).toBe('PASSWORD_POLICY')

    const badToken = await postJson(app, new CookieJar(), '/api/v1/tenant/staff/invitations/activate', {
      token: 'invalid-token-with-at-least-twenty-chars',
      password: syntheticPassword,
    })
    expect(badToken.statusCode).toBe(401)

    await activateInvitation(invited)

    const initialList = await getJson(app, ownerJar, '/api/v1/tenant/staff?role=receptionist')
    expect(initialList.statusCode).toBe(200)
    receptionistMembershipId = ((await body(initialList)).items as Array<Record<string, unknown>>)[0]!
      .membershipId as string
    const viewGrant = await postJson(
      app,
      ownerJar,
      `/api/v1/tenant/staff/${receptionistMembershipId}/permission-overrides`,
      { permissionCode: 'tenant.staff.view', effect: 'grant', reason: 'Synthetic staff view grant for receptionist' },
    )
    expect(viewGrant.statusCode).toBe(200)

    const replay = await postJson(app, new CookieJar(), '/api/v1/tenant/staff/invitations/activate', {
      token,
      password: syntheticPassword,
    })
    expect(replay.statusCode).toBe(401)

    const receptionistJar = await loginStaff(receptionistEmail)
    const filtered = await getJson(app, receptionistJar, '/api/v1/tenant/staff?role=receptionist&pageSize=10')
    expect(filtered.statusCode).toBe(200)
    const staff = (await body(filtered)).items as Array<Record<string, unknown>>
    expect(staff).toHaveLength(1)
    receptionistMembershipId = staff[0]!.membershipId as string
    expect(staff[0]!.branchName).toBeTruthy()
    expect(staff[0]!.departmentName).toBeTruthy()

    const detail = await getJson(app, ownerJar, `/api/v1/tenant/staff/${receptionistMembershipId}`)
    expect(detail.statusCode).toBe(200)
    expect(JSON.stringify(await body(detail))).not.toContain('passwordHash')
  })

  it('prevents permission escalation, platform grants, and self-modification', async () => {
    const platformGrant = await postJson(
      app,
      ownerJar,
      `/api/v1/tenant/staff/${receptionistMembershipId}/permission-overrides`,
      { permissionCode: 'platform.users.manage', effect: 'grant', reason: 'Synthetic platform grant attempt' },
    )
    expect(platformGrant.statusCode).toBe(400)
    expect(platformGrant.json().code).toBe('VALIDATION_ERROR')

    const selfGrant = await postJson(
      app,
      ownerJar,
      `/api/v1/tenant/staff/${ownerMembershipId}/permission-overrides`,
      { permissionCode: 'tenant.staff.manage', effect: 'grant', reason: 'Synthetic self override attempt' },
    )
    expect(selfGrant.statusCode).toBe(409)
    expect(selfGrant.json().code).toBe('SELF_OVERRIDE_PROTECTED')

    const granted = await postJson(
      app,
      ownerJar,
      `/api/v1/tenant/staff/${receptionistMembershipId}/permission-overrides`,
      { permissionCode: 'tenant.staff.manage', effect: 'grant', reason: 'Synthetic approved staff management grant' },
    )
    expect(granted.statusCode).toBe(200)

    const receptionistJar = await loginStaff(receptionistEmail)
    const unheld = await postJson(
      app,
      receptionistJar,
      `/api/v1/tenant/staff/${receptionistMembershipId}/permission-overrides`,
      { permissionCode: 'tenant.doctors.manage', effect: 'grant', reason: 'Synthetic unheld permission grant attempt' },
    )
    expect(unheld.statusCode).toBe(403)
    expect(unheld.json().code).toBe('PERMISSION_NOT_HELD')

    const escalation = await postJson(app, receptionistJar, '/api/v1/tenant/staff/invitations', {
      fullName: 'Synthetic Escalation Owner',
      email: 'phase5.escalation@synthetic.example',
      role: 'tenant_owner',
      reason: 'Synthetic role escalation attempt',
    })
    expect(escalation.statusCode).toBe(403)
    expect(escalation.json().code).toBe('PRIVILEGE_ESCALATION')

    const ownerGrant = await postJson(
      app,
      ownerJar,
      `/api/v1/tenant/staff/${receptionistMembershipId}/permission-overrides`,
      { permissionCode: 'tenant.doctors.manage', effect: 'grant', reason: 'Synthetic approved doctor management grant' },
    )
    expect(ownerGrant.statusCode).toBe(200)

    const removed = await deleteJsonBody(
      ownerJar,
      `/api/v1/tenant/staff/${receptionistMembershipId}/permission-overrides/tenant.doctors.manage`,
      { reason: 'Synthetic permission override removal' },
    )
    expect(removed.statusCode).toBe(200)

    const detail = await getJson(app, ownerJar, `/api/v1/tenant/staff/${receptionistMembershipId}`)
    const overrides = (await body(detail)).permissionOverrides as Array<{ permissionCode: string }>
    expect(overrides.map((item) => item.permissionCode)).toEqual(['tenant.staff.manage', 'tenant.staff.view'])
  })

  it('suspends, reactivates, and revokes staff access and tenant-scoped sessions', async () => {
    const invited = await postJson(app, ownerJar, '/api/v1/tenant/staff/invitations', {
      fullName: 'Synthetic Nurse',
      email: nurseEmail,
      role: 'nurse',
      branchId,
      departmentId,
      reason: 'Synthetic nurse invitation',
    })
    expect(invited.statusCode).toBe(201)
    await activateInvitation(invited)
    const list = await getJson(app, ownerJar, '/api/v1/tenant/staff?role=nurse')
    nurseMembershipId = ((await body(list)).items as Array<Record<string, unknown>>)[0]!.membershipId as string
    const viewGrant = await postJson(
      app,
      ownerJar,
      `/api/v1/tenant/staff/${nurseMembershipId}/permission-overrides`,
      { permissionCode: 'tenant.staff.view', effect: 'grant', reason: 'Synthetic staff view grant for nurse' },
    )
    expect(viewGrant.statusCode).toBe(200)

    const nurseJar = await loginStaff(nurseEmail)
    const visible = await getJson(app, nurseJar, '/api/v1/tenant/staff')
    expect(visible.statusCode).toBe(200)

    const suspended = await postJson(app, ownerJar, `/api/v1/tenant/staff/${nurseMembershipId}/status`, {
      status: 'suspended',
      reason: 'Synthetic temporary nurse suspension',
    })
    expect(suspended.statusCode).toBe(200)
    const denied = await getJson(app, nurseJar, '/api/v1/tenant/staff')
    expect(denied.statusCode).toBe(403)

    const reactivated = await postJson(app, ownerJar, `/api/v1/tenant/staff/${nurseMembershipId}/status`, {
      status: 'active',
      reason: 'Synthetic nurse reactivation',
    })
    expect(reactivated.statusCode).toBe(200)
    const allowed = await getJson(app, nurseJar, '/api/v1/tenant/staff')
    expect(allowed.statusCode).toBe(200)

    const revoked = await postJson(app, ownerJar, `/api/v1/tenant/staff/${nurseMembershipId}/revoke`, {
      reason: 'Synthetic permanent clinic access revocation',
    })
    expect(revoked.statusCode).toBe(200)
    const revokedDetail = await getJson(app, ownerJar, `/api/v1/tenant/staff/${nurseMembershipId}`)
    expect((await body(revokedDetail)).revokedAt).toBeTruthy()
    const blocked = await getJson(app, nurseJar, '/api/v1/tenant/staff')
    expect(blocked.statusCode).toBe(401)

    const sessions = await db.pools.migration.query<{ status: string }>(
      `SELECT status FROM sessions WHERE user_id = (SELECT user_id FROM tenant_memberships WHERE membership_id = $1)
        AND active_tenant_id = $2`,
      [nurseMembershipId, tenantId],
    )
    expect(sessions.rows.length).toBeGreaterThan(0)
    expect(sessions.rows.every((row) => row.status === 'revoked')).toBe(true)

    const pendingInvite = await postJson(app, ownerJar, '/api/v1/tenant/staff/invitations', {
      fullName: 'Synthetic Accountant',
      email: accountantEmail,
      role: 'accountant',
      reason: 'Synthetic accountant invitation for transition test',
    })
    expect(pendingInvite.statusCode).toBe(201)
    const pendingList = await getJson(app, ownerJar, '/api/v1/tenant/staff?role=accountant')
    const pendingId = ((await body(pendingList)).items as Array<Record<string, unknown>>)[0]!.membershipId as string
    const directActivate = await postJson(app, ownerJar, `/api/v1/tenant/staff/${pendingId}/status`, {
      status: 'active',
      reason: 'Synthetic invalid direct activation attempt',
    })
    expect(directActivate.statusCode).toBe(409)
    expect(directActivate.json().code).toBe('INVALID_MEMBERSHIP_TRANSITION')
  })

  it('keeps multi-clinic users isolated and ignores X-Tenant-Id hints', async () => {
    const selectedB = await postJson(app, ownerJar, '/api/v1/auth/tenant', { tenantId: tenantBId })
    expect(selectedB.statusCode).toBe(200)

    const staffB = await getJson(app, ownerJar, '/api/v1/tenant/staff?pageSize=100')
    expect(staffB.statusCode).toBe(200)
    const itemsB = (await body(staffB)).items as Array<Record<string, unknown>>
    expect(itemsB).toHaveLength(1)
    expect(itemsB.every((item) => item.email === ownerEmail)).toBe(true)

    const crossTenantDetail = await getJson(app, ownerJar, `/api/v1/tenant/staff/${receptionistMembershipId}`)
    expect(crossTenantDetail.statusCode).toBe(404)

    const spoofed = await app.inject({
      method: 'GET',
      url: '/api/v1/tenant/staff?pageSize=100',
      headers: {
        cookie: ownerJar.header(),
        'x-tenant-id': tenantId,
        'user-agent': 'synthetic-test-agent',
      },
    })
    expect(spoofed.statusCode).toBe(200)
    const spoofedItems = (await body(spoofed)).items as Array<Record<string, unknown>>
    expect(spoofedItems.some((item) => item.email === receptionistEmail)).toBe(false)

    const restored = await postJson(app, ownerJar, '/api/v1/auth/tenant', { tenantId })
    expect(restored.statusCode).toBe(200)
  })

  it('manages doctor profiles, duplicate licenses, invalid references, and plan entitlements', async () => {
    const created = await postJson(app, ownerJar, '/api/v1/tenant/doctors', {
      displayName: 'د. synthetic',
      userId: ownerUserId,
      branchId,
      departmentId,
      licenseNumber: 'SYN-LIC-1001',
      bio: 'Synthetic doctor profile',
      status: 'active',
      reason: 'Synthetic doctor profile creation',
    })
    expect(created.statusCode).toBe(201)
    expect((await body(created)).userId).toBe(ownerUserId)

    const duplicate = await postJson(app, ownerJar, '/api/v1/tenant/doctors', {
      displayName: 'د. synthetic duplicate',
      licenseNumber: 'syn-lic-1001',
      reason: 'Synthetic duplicate doctor license attempt',
    })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().code).toBe('DOCTOR_CONFLICT')

    const invalidUser = await postJson(app, ownerJar, '/api/v1/tenant/doctors', {
      displayName: 'د. synthetic invalid user',
      userId: randomUUID(),
      reason: 'Synthetic invalid doctor user attempt',
    })
    expect(invalidUser.statusCode).toBe(400)
    expect(invalidUser.json().code).toBe('INVALID_DOCTOR_USER')

    const search = await getJson(app, ownerJar, '/api/v1/tenant/doctors?search=SYN-LIC-1001')
    expect(search.statusCode).toBe(200)
    expect((await body(search)).total).toBe(1)

    const doctorId = ((await body(search)).items as Array<Record<string, unknown>>)[0]!.id as string
    const deactivated = await patchJson(app, ownerJar, `/api/v1/tenant/doctors/${doctorId}`, {
      status: 'inactive',
      reason: 'Synthetic doctor deactivation',
    })
    expect(deactivated.statusCode).toBe(200)
    expect((await body(deactivated)).status).toBe('inactive')

    await db.pools.migration.query(
      `UPDATE subscription_plans SET limits_json = '{"branches":5,"staff":8,"doctors":0,"patients":100}'::jsonb
        WHERE plan_id = $1`,
      [planId],
    )
    const blocked = await postJson(app, ownerJar, '/api/v1/tenant/doctors', {
      displayName: 'د. synthetic over limit',
      reason: 'Synthetic entitlement limit attempt',
    })
    expect(blocked.statusCode).toBe(409)
    expect(blocked.json().code).toBe('ENTITLEMENT_LIMIT_REACHED')
  })

  it('records tenant-scoped audit entries and enforces RLS on tenant tables', async () => {
    const audit = await getJson(app, ownerJar, '/api/v1/tenant/audit?search=branch_created&pageSize=100')
    expect(audit.statusCode).toBe(200)
    expect((await body(audit)).total).toBeGreaterThan(0)

    const auditRows = await db.pools.migration.query<{ tenantId: string }>(
      'SELECT tenant_id::text AS "tenantId" FROM audit_logs',
    )
    expect(auditRows.rows.every((row) => row.tenantId === tenantId || row.tenantId === tenantBId)).toBe(true)

    const outside = await db.pools.tenant.query<{ total: string }>(
      'SELECT count(*)::text AS total FROM branches',
    )
    expect(outside.rows[0]?.total).toBe('0')

    const scoped = await withTenantTransaction(db.pools.tenant, tenantId, async (client) => {
      const result = await client.query<{ total: string }>('SELECT count(*)::text AS total FROM branches')
      const foreign = await client.query<{ total: string }>(
        'SELECT count(*)::text AS total FROM branches WHERE tenant_id = $1',
        [tenantBId],
      )
      return { total: result.rows[0]!.total, foreign: foreign.rows[0]!.total }
    })
    expect(Number(scoped.total)).toBeGreaterThan(0)
    expect(scoped.foreign).toBe('0')
  })
})
