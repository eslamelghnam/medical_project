import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateTotpCode } from '../../src/lib/totp.js'
import { syntheticPassword } from '../config.js'
import {
  buildTestApp,
  CookieJar,
  createPasswordUser,
  getJson,
  postJson,
  setSessionTimestamps,
} from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'
import { createTenantWithSyntheticAdmin } from './platformContext.js'

let db: TestDatabase
let app: FastifyInstance
let doctorJar: CookieJar
let ownerJar: CookieJar
let otherTenantJar: CookieJar
let planId: string
let tenantId: string
let otherTenantId: string
let doctorUserId: string
let doctorId: string
let patientId: string
let otherPatientId: string
let encounterId: string
let ownerTotpSecret: string

const reason = 'Synthetic Phase7 records workflow'
const checksum = 'a'.repeat(64)

type JsonBody = {
  id: string
  isVerified?: boolean
  verifiedAt?: string | null
  supersedesId?: string | null
  supersededById?: string | null
  sourceCode?: string
  isDemo?: boolean
  sourceLabel?: string
  downloadUrl?: string | null
  scanStatus?: string
  uploadStatus?: string
  items?: Array<Record<string, unknown>>
  sections?: Record<string, Array<Record<string, unknown>>>
  timeline?: Array<{ kind: string; id: string; at: string | null; label: string }>
  code?: string
  [key: string]: unknown
}

async function body(response: Awaited<ReturnType<FastifyInstance['inject']>>): Promise<JsonBody> {
  return response.json() as JsonBody
}

async function createTenantFixture(slug: string): Promise<string> {
  const created = await createTenantWithSyntheticAdmin(db.pools.migration, {
    slug,
    displayName: `Synthetic Phase7 ${slug}`,
    reason,
  })
  await db.pools.migration.query(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, expires_at, reason)
     VALUES ($1, $2, 'trial', now() + interval '30 days', $3)`,
    [created, planId, reason],
  )
  return created
}

async function loginAndSelect(identifier: string, tenant = tenantId): Promise<CookieJar> {
  const jar = new CookieJar()
  const login = await postJson(app, jar, '/api/v1/auth/login', { identifier, password: syntheticPassword })
  expect(login.statusCode).toBe(200)
  const selected = await postJson(app, jar, '/api/v1/auth/tenant', { tenantId: tenant })
  expect(selected.statusCode).toBe(200)
  return jar
}

beforeAll(async () => {
  db = await startTestDatabase()
  app = await buildTestApp(db.pools)

  const plan = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO subscription_plans (
       code, name, billing_interval, price_minor, currency_code, trial_days, features_json, limits_json, status
     ) VALUES ('phase7-record-plan', 'Synthetic Phase7 Plan', 'monthly', 0, 'SAR', 30,
               '[]'::jsonb, '{"branches":5,"staff":8,"doctors":4,"patients":100}'::jsonb, 'active')
     RETURNING plan_id::text AS id`,
  )
  planId = plan.rows[0]!.id
  tenantId = await createTenantFixture(`phase7-clinic-${Date.now()}`)
  otherTenantId = await createTenantFixture(`phase7-other-${Date.now()}`)

  const owner = await createPasswordUser(db.pools, {
    identifier: 'phase7.owner@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Phase7 Owner',
    roleName: 'tenant_owner',
    tenantId,
  })
  await db.pools.migration.query(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status)
     VALUES ($1, $2, (SELECT role_id FROM roles WHERE scope = 'tenant' AND name = 'tenant_owner'), 'active')`,
    [otherTenantId, owner.userId],
  )
  ownerJar = new CookieJar()
  const ownerLogin = await postJson(app, ownerJar, '/api/v1/auth/login', {
    identifier: 'phase7.owner@synthetic.example',
    password: syntheticPassword,
  })
  expect(ownerLogin.statusCode).toBe(200)
  const enrollment = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/enroll', {})
  expect(enrollment.statusCode).toBe(200)
  ownerTotpSecret = (await body(enrollment)).secret as string
  const activated = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/activate', {
    code: generateTotpCode(ownerTotpSecret),
  })
  expect(activated.statusCode).toBe(200)
  const selected = await postJson(app, ownerJar, '/api/v1/auth/tenant', { tenantId })
  expect(selected.statusCode).toBe(200)
  await createPasswordUser(db.pools, {
    identifier: 'phase7.other.doctor@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Phase7 Other Tenant Doctor',
    roleName: 'doctor',
    tenantId: otherTenantId,
  })
  otherTenantJar = await loginAndSelect('phase7.other.doctor@synthetic.example', otherTenantId)

  const doctor = await createPasswordUser(db.pools, {
    identifier: 'phase7.doctor@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Phase7 Doctor',
    roleName: 'doctor',
    tenantId,
  })
  doctorUserId = doctor.userId
  const doctorRow = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO doctors (tenant_id, user_id, license_number, display_name, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING doctor_id::text AS id`,
    [tenantId, doctorUserId, 'PHASE7-LIC-1', 'Synthetic Phase7 Doctor'],
  )
  doctorId = doctorRow.rows[0]!.id
  doctorJar = await loginAndSelect('phase7.doctor@synthetic.example')

  const patient = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO patients (tenant_id, mrn, full_name) VALUES ($1, $2, $3)
     RETURNING patient_id::text AS id`,
    [tenantId, 'MRN-700001', 'Synthetic Phase7 Patient'],
  )
  patientId = patient.rows[0]!.id
  const otherPatient = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO patients (tenant_id, mrn, full_name) VALUES ($1, $2, $3)
     RETURNING patient_id::text AS id`,
    [tenantId, 'MRN-700002', 'Synthetic Phase7 Other Patient'],
  )
  otherPatientId = otherPatient.rows[0]!.id
  const encounter = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO encounters (tenant_id, patient_id, doctor_id, status)
     VALUES ($1, $2, $3, 'in_progress') RETURNING encounter_id::text AS id`,
    [tenantId, patientId, doctorId],
  )
  encounterId = encounter.rows[0]!.id
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Phase 7 medical records', () => {
  it('denies unauthenticated access and doctor access to a patient without an owned encounter', async () => {
    const anonymous = await app.inject({
      method: 'GET',
      url: `/api/v1/tenant/patients/${patientId}/allergies`,
    })
    expect(anonymous.statusCode).toBe(401)

    const foreignPatient = await postJson(
      app,
      doctorJar,
      `/api/v1/tenant/patients/${otherPatientId}/allergies`,
      { substance: 'Penicillin', severityCode: 'severe', reason },
    )
    expect(foreignPatient.statusCode).toBe(404)
    expect((await body(foreignPatient)).code).toBe('CLINICAL_RECORD_NOT_FOUND')
  })

  it('records, verifies and versions allergies; verified rows are immutable', async () => {
    const created = await postJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/allergies`, {
      substance: 'Penicillin',
      reaction: 'Synthetic rash',
      severityCode: 'severe',
      criticalFlag: true,
      reason,
    })
    expect(created.statusCode).toBe(201)
    const allergy = await body(created)
    expect(allergy.isVerified).toBe(false)
    expect(allergy.verifiedAt).toBeNull()
    expect(allergy.criticalFlag).toBe(true)

    const list = await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/allergies`)
    expect(list.statusCode).toBe(200)
    expect((await body(list)).items).toHaveLength(1)

    const verified = await postJson(app, doctorJar, `/api/v1/tenant/allergies/${allergy.id}/verify`, { reason })
    expect(verified.statusCode).toBe(200)
    const verifiedBody = await body(verified)
    expect(verifiedBody.isVerified).toBe(true)
    expect(verifiedBody.verifiedAt).toBeTruthy()

    await expect(
      db.pools.migration.query(
        `UPDATE allergies SET substance = 'Tampered' WHERE tenant_id = $1 AND allergy_id = $2`,
        [tenantId, allergy.id],
      ),
    ).rejects.toThrow(/immutable/i)
    await expect(
      db.pools.migration.query('DELETE FROM allergies WHERE tenant_id = $1 AND allergy_id = $2', [tenantId, allergy.id]),
    ).rejects.toThrow(/DELETE is not permitted/i)

    const corrected = await postJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/allergies`, {
      substance: 'Penicillin',
      reaction: 'Synthetic corrected reaction',
      severityCode: 'moderate',
      supersedesId: allergy.id,
      reason,
    })
    expect(corrected.statusCode).toBe(201)
    const correction = await body(corrected)
    expect(correction.supersedesId).toBe(allergy.id)
    expect(correction.isVerified).toBe(false)

    const history = await body(await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/allergies`))
    const original = history.items?.find((item) => item.id === allergy.id)
    expect(original?.supersededById).toBe(correction.id)
    expect(history.items).toHaveLength(2)

    const reverify = await postJson(app, doctorJar, `/api/v1/tenant/allergies/${correction.id}/verify`, { reason })
    expect(reverify.statusCode).toBe(200)
    expect((await body(reverify)).verifiedAt).toBeTruthy()
  })

  it('records observations with explicit real/demo labels and keeps them append-only', async () => {
    const real = await postJson(app, doctorJar, '/api/v1/tenant/observations', {
      patientId,
      encounterId,
      code: 'systolic_bp',
      value: '120',
      unit: 'mmHg',
      sourceCode: 'real',
      reason,
    })
    expect(real.statusCode).toBe(201)
    const realBody = await body(real)
    expect(realBody.isDemo).toBe(false)
    expect(realBody.sourceCode).toBe('real')

    const demo = await postJson(app, doctorJar, '/api/v1/tenant/observations', {
      patientId,
      encounterId,
      code: 'heart_rate',
      value: '72',
      unit: '/min',
      sourceCode: 'demo',
      reason,
    })
    expect(demo.statusCode).toBe(201)
    const demoBody = await body(demo)
    expect(demoBody.isDemo).toBe(true)
    expect(demoBody.sourceLabel).toContain('تجريبي')

    const filtered = await getJson(
      app,
      doctorJar,
      `/api/v1/tenant/patients/${patientId}/observations?sourceCode=demo`,
    )
    expect(filtered.statusCode).toBe(200)
    const filteredBody = await body(filtered)
    expect(filteredBody.items).toHaveLength(1)
    expect(filteredBody.items?.[0]?.isDemo).toBe(true)

    await expect(
      db.pools.migration.query(
        `UPDATE observations SET value_text = '999' WHERE tenant_id = $1 AND observation_id = $2`,
        [tenantId, demoBody.id],
      ),
    ).rejects.toThrow(/append-only/i)

    const record = await body(await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/record`))
    expect(record.sections?.observations?.some((item) => item.id === demoBody.id)).toBe(true)
    expect(record.timeline?.some((item) => item.kind === 'observation')).toBe(true)
  })

  it('links metadata-only private documents without exposing a download URL', async () => {
    const storeKey = `phase7/${tenantId}/synthetic-report.txt`
    const created = await postJson(app, ownerJar, `/api/v1/tenant/patients/${patientId}/documents`, {
      storageBucket: 'eyadaty-private-synthetic',
      storageKey: storeKey,
      mimeType: 'text/plain',
      sizeBytes: 128,
      checksumSha256: checksum,
      categoryCode: 'lab_report',
      title: 'Synthetic report',
      documentDate: '2026-01-15',
      reason,
    })
    expect(created.statusCode).toBe(201)
    const document = await body(created)
    expect(document.downloadUrl).toBeNull()
    expect(document.scanStatus).toBe('pending')
    expect(document.uploadStatus).toBe('registered')

    const list = await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/documents`)
    expect(list.statusCode).toBe(200)
    expect((await body(list)).items?.some((item) => item.id === document.id)).toBe(true)

    const doctorAttempt = await postJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/documents`, {
      storageBucket: 'eyadaty-private-synthetic',
      storageKey: `${storeKey}-doctor`,
      mimeType: 'text/plain',
      sizeBytes: 64,
      checksumSha256: checksum,
      categoryCode: 'other',
      title: 'Doctor should not link',
      reason,
    })
    expect(doctorAttempt.statusCode).toBe(403)

    await expect(
      db.pools.migration.query(
        'DELETE FROM patient_documents WHERE tenant_id = $1 AND document_id = $2',
        [tenantId, document.id],
      ),
    ).rejects.toThrow(/DELETE is not permitted/i)
  })

  it('writes access logs for every new patient read and isolates other tenants', async () => {
    await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/allergies`)
    await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/observations`)
    await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/documents`)
    const logs = await db.pools.migration.query<{ endpoint: string }>(
      `SELECT endpoint FROM access_logs
        WHERE tenant_id = $1 AND patient_id = $2
          AND endpoint IN (
            '/tenant/patients/:id/allergies',
            '/tenant/patients/:id/observations',
            '/tenant/patients/:id/documents'
          )
        ORDER BY created_at DESC`,
      [tenantId, patientId],
    )
    const endpoints = new Set(logs.rows.map((row) => row.endpoint))
    expect(endpoints.has('/tenant/patients/:id/allergies')).toBe(true)
    expect(endpoints.has('/tenant/patients/:id/observations')).toBe(true)
    expect(endpoints.has('/tenant/patients/:id/documents')).toBe(true)

    const crossTenant = await getJson(
      app,
      otherTenantJar,
      `/api/v1/tenant/patients/${patientId}/allergies`,
    )
    expect(crossTenant.statusCode).toBe(404)
    expect((await body(crossTenant)).code).toBe('PATIENT_NOT_FOUND')
  })

  it('requires a recent authenticated session before allergy verification', async () => {
    const created = await postJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/allergies`, {
      substance: 'Latex',
      severityCode: 'mild',
      reason,
    })
    expect(created.statusCode).toBe(201)
    const allergyId = (await body(created)).id
    await setSessionTimestamps(db.pools, doctorJar, { createdAt: new Date(Date.now() - 45 * 60 * 1000) })
    const stale = await postJson(app, doctorJar, `/api/v1/tenant/allergies/${allergyId}/verify`, { reason })
    expect(stale.statusCode).toBe(403)
    expect((await body(stale)).code).toBe('RECENT_AUTHENTICATION_REQUIRED')
    await setSessionTimestamps(db.pools, doctorJar, { createdAt: new Date() })
    const fresh = await postJson(app, doctorJar, `/api/v1/tenant/allergies/${allergyId}/verify`, { reason })
    expect(fresh.statusCode).toBe(200)
  })

  it('never accepts a direct write of a verifier timestamp without the verification workflow', async () => {
    const created = await postJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/allergies`, {
      substance: 'Shellfish',
      severityCode: 'moderate',
      reason,
    })
    expect(created.statusCode).toBe(201)
    const allergyId = (await body(created)).id
    await expect(
      db.pools.migration.query(
        `UPDATE allergies SET verified_by = $3, verified_at = now()
          WHERE tenant_id = $1 AND allergy_id = $2`,
        [tenantId, allergyId, doctorUserId],
      ),
    ).rejects.toThrow(/verification workflow/i)
  })
})
