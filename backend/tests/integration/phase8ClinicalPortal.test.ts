import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hmacHex } from '../../src/lib/crypto.js'
import { testEnv, syntheticPassword } from '../config.js'
import {
  buildTestApp,
  CookieJar,
  createPasswordUser,
  getJson,
  postJson,
  recoverOtpCode,
} from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'
import { createTenantWithSyntheticAdmin } from './platformContext.js'

const env = testEnv()
const portalIdentifier = 'phase8.portal@synthetic.example'
const reason = 'Synthetic Phase8 clinical portal workflow'

let db: TestDatabase
let app: FastifyInstance
let doctorJar: CookieJar
let otherTenantJar: CookieJar
let portalJar: CookieJar
let planId: string
let tenantId: string
let otherTenantId: string
let doctorUserId: string
let doctorId: string
let patientId: string
let allergyPatientId: string
let signedEncounterId: string
let allergyEncounterId: string
let medicationId: string
let otherTenantMedicationId: string

type JsonBody = {
  id?: string
  patientId?: string
  status?: string
  items?: Array<Record<string, unknown>>
  patients?: Array<Record<string, unknown>>
  sections?: Record<string, Array<Record<string, unknown>>>
  resultCode?: string
  detailCode?: string
  code?: string
  message?: string
  [key: string]: unknown
}

function body(response: Awaited<ReturnType<FastifyInstance['inject']>>): JsonBody {
  return response.json() as JsonBody
}

async function createTenantFixture(slug: string): Promise<string> {
  const created = await createTenantWithSyntheticAdmin(db.pools.migration, {
    slug,
    displayName: `Synthetic Phase8 ${slug}`,
    reason,
  })
  await db.pools.migration.query(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, expires_at, reason)
     VALUES ($1, $2, 'trial', now() + interval '30 days', $3)`,
    [created, planId, reason],
  )
  return created
}

async function loginAndSelect(identifier: string, selectedTenant: string): Promise<CookieJar> {
  const jar = new CookieJar()
  const login = await postJson(app, jar, '/api/v1/auth/login', { identifier, password: syntheticPassword })
  expect(login.statusCode).toBe(200)
  const selected = await postJson(app, jar, '/api/v1/auth/tenant', { tenantId: selectedTenant })
  expect(selected.statusCode).toBe(200)
  return jar
}

async function loginPortal(): Promise<CookieJar> {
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
  return jar
}

beforeAll(async () => {
  db = await startTestDatabase()
  app = await buildTestApp(db.pools, { PORTAL_OTP_MODE: 'test' })

  const plan = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO subscription_plans (
       code, name, billing_interval, price_minor, currency_code, trial_days, features_json, limits_json, status
     ) VALUES ('phase8-plan', 'Synthetic Phase8 Plan', 'monthly', 0, 'SAR', 30,
               '[]'::jsonb, '{"branches":5,"staff":8,"doctors":4,"patients":100}'::jsonb, 'active')
      RETURNING plan_id::text AS id`,
  )
  planId = plan.rows[0]!.id
  tenantId = await createTenantFixture(`phase8-clinic-${Date.now()}`)
  otherTenantId = await createTenantFixture(`phase8-other-${Date.now()}`)

  const doctor = await createPasswordUser(db.pools, {
    identifier: 'phase8.doctor@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Phase8 Doctor',
    roleName: 'doctor',
    tenantId,
  })
  doctorUserId = doctor.userId
  const doctorRow = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO doctors (tenant_id, user_id, license_number, display_name, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING doctor_id::text AS id`,
    [tenantId, doctorUserId, 'PHASE8-LIC-1', 'Synthetic Phase8 Doctor'],
  )
  doctorId = doctorRow.rows[0]!.id
  doctorJar = await loginAndSelect('phase8.doctor@synthetic.example', tenantId)

  await createPasswordUser(db.pools, {
    identifier: 'phase8.other.doctor@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Phase8 Other Doctor',
    roleName: 'doctor',
    tenantId: otherTenantId,
  })
  otherTenantJar = await loginAndSelect('phase8.other.doctor@synthetic.example', otherTenantId)

  const patient = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO patients (tenant_id, mrn, full_name) VALUES ($1, $2, $3)
      RETURNING patient_id::text AS id`,
    [tenantId, 'MRN-800001', 'Synthetic Phase8 Patient'],
  )
  patientId = patient.rows[0]!.id
  const allergyPatient = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO patients (tenant_id, mrn, full_name) VALUES ($1, $2, $3)
      RETURNING patient_id::text AS id`,
    [tenantId, 'MRN-800002', 'Synthetic Phase8 Allergy Patient'],
  )
  allergyPatientId = allergyPatient.rows[0]!.id

  const signedEncounter = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO encounters (tenant_id, patient_id, doctor_id, status, signed_by, signed_at)
     VALUES ($1, $2, $3, 'signed', $4, now()) RETURNING encounter_id::text AS id`,
    [tenantId, patientId, doctorId, doctorUserId],
  )
  signedEncounterId = signedEncounter.rows[0]!.id
  const allergyEncounter = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO encounters (tenant_id, patient_id, doctor_id, status, signed_by, signed_at)
     VALUES ($1, $2, $3, 'signed', $4, now()) RETURNING encounter_id::text AS id`,
    [tenantId, allergyPatientId, doctorId, doctorUserId],
  )
  allergyEncounterId = allergyEncounter.rows[0]!.id

  await db.pools.migration.query(
    `INSERT INTO allergies (tenant_id, patient_id, substance, severity_code, verified_by, verified_at)
     VALUES ($1, $2, $3, 'severe', $4, now())`,
    [tenantId, allergyPatientId, 'Synthetic substance', doctorUserId],
  )

  const medication = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO medications (tenant_id, code, display_name, generic_name)
     VALUES ($1, $2, $3, $4) RETURNING medication_id::text AS id`,
    [tenantId, 'PHASE8-001', 'Synthetic tablet', 'synthetic substance'],
  )
  medicationId = medication.rows[0]!.id
  const otherMedication = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO medications (tenant_id, code, display_name, generic_name)
     VALUES ($1, $2, $3, $4) RETURNING medication_id::text AS id`,
    [otherTenantId, 'PHASE8-OTHER', 'Other tenant tablet', 'other substance'],
  )
  otherTenantMedicationId = otherMedication.rows[0]!.id

  // Signed portal-facing data is inserted directly so portal tests do not depend
  // on the order in which API workflow tests run.
  const portalPrescription = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO prescriptions (tenant_id, patient_id, encounter_id, prescriber_id, status, signed_by, signed_at)
     VALUES ($1, $2, $3, $4, 'active', $4, now()) RETURNING prescription_id::text AS id`,
    [tenantId, patientId, signedEncounterId, doctorUserId],
  )
  await db.pools.migration.query(
    `INSERT INTO prescription_items (tenant_id, prescription_id, medication_id, medication_name, dose, route_code, frequency_code)
     VALUES ($1, $2, $3, $4, '1 tablet', 'oral', 'daily')`,
    [tenantId, portalPrescription.rows[0]!.id, medicationId, 'Synthetic tablet'],
  )
  await db.pools.migration.query(
    `INSERT INTO encounter_notes (tenant_id, encounter_id, patient_id, note_type, body, signed_at)
     VALUES ($1, $2, $3, 'plan', $4, now())`,
    [tenantId, signedEncounterId, patientId, 'Synthetic signed care plan'],
  )
  await db.pools.migration.query(
    `INSERT INTO encounter_notes (tenant_id, encounter_id, patient_id, note_type, body)
     VALUES ($1, $2, $3, 'plan', $4)`,
    [tenantId, signedEncounterId, patientId, 'Synthetic unsigned note must not appear'],
  )
  const labOrder = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO lab_orders (tenant_id, patient_id, test_name, status, completed_at)
     VALUES ($1, $2, $3, 'completed', now()) RETURNING lab_order_id::text AS id`,
    [tenantId, patientId, 'Synthetic completed panel'],
  )
  await db.pools.migration.query(
    `INSERT INTO lab_results (tenant_id, patient_id, lab_order_id, value_text, status, verified_by, verified_at)
     VALUES ($1, $2, $3, '7.1', 'verified', $4, now())`,
    [tenantId, patientId, labOrder.rows[0]!.id, doctorUserId],
  )
  await db.pools.migration.query(
    `INSERT INTO lab_results (tenant_id, patient_id, lab_order_id, value_text, status)
     VALUES ($1, $2, $3, '8.8', 'preliminary')`,
    [tenantId, patientId, labOrder.rows[0]!.id],
  )
  await db.pools.migration.query(
    `INSERT INTO portal_messages (tenant_id, patient_id, sender_role, body)
     VALUES ($1, $2, 'clinic', $3)`,
    [tenantId, patientId, 'Synthetic clinic message'],
  )

  const portalUser = await db.pools.migration.query<{ userId: string }>(
    `INSERT INTO users (full_name, primary_email, status) VALUES ('Synthetic Phase8 Portal User', $1, 'active')
      RETURNING user_id::text AS "userId"`,
    [portalIdentifier],
  )
  await db.pools.migration.query(
    `INSERT INTO identities (user_id, provider, provider_key) VALUES ($1, 'otp', $2)`,
    [portalUser.rows[0]!.userId, hmacHex(env.SESSION_PEPPER, `portal:${portalIdentifier}`)],
  )
  await db.pools.migration.query(
    `INSERT INTO patient_portal_access
       (tenant_id, patient_id, user_id, relationship_code, status, verified_by_staff_id)
     VALUES ($1, $2, $3, 'self', 'active', $4)`,
    [tenantId, patientId, portalUser.rows[0]!.userId, doctorUserId],
  )

  portalJar = await loginPortal()
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Phase 8 prescriptions, lab results, and patient portal', () => {
  it('lists the tenant medication catalog without cross-tenant leakage', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/tenant/medications' })
    expect(anonymous.statusCode).toBe(401)

    const own = await getJson(app, doctorJar, '/api/v1/tenant/medications')
    expect(own.statusCode).toBe(200)
    const ownIds = (body(own).items ?? []).map((item) => item.id)
    expect(ownIds).toContain(medicationId)
    expect(ownIds).not.toContain(otherTenantMedicationId)

    const foreign = await getJson(app, otherTenantJar, '/api/v1/tenant/medications')
    const foreignIds = (body(foreign).items ?? []).map((item) => item.id)
    expect(foreignIds).toContain(otherTenantMedicationId)
    expect(foreignIds).not.toContain(medicationId)
  })

  it('reports allergy conflicts, blocks signing, and signs a clear prescription', async () => {
    const conflictDraft = await postJson(app, doctorJar, '/api/v1/tenant/prescriptions', {
      patientId: allergyPatientId,
      encounterId: allergyEncounterId,
    })
    expect(conflictDraft.statusCode).toBe(201)
    const conflictId = body(conflictDraft).id!
    const added = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${conflictId}/items`, {
      medicationId,
      medicationName: 'Synthetic tablet',
      dose: '1 tablet',
      routeCode: 'oral',
      frequencyCode: 'daily',
      reason,
    })
    // Adding an item now evaluates contraindications before persistence. The
    // blocked decision is still audited, but the unsafe item is never stored.
    expect(added.statusCode).toBe(409)
    expect(added.json().code).toBe('PRESCRIPTION_CONTRAINDICATION')

    const check = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${conflictId}/contraindication-checks`, {
      medicationId,
      reason,
    })
    expect(check.statusCode).toBe(201)
    expect(body(check)).toMatchObject({ resultCode: 'conflict', detailCode: 'verified_allergy_name_match' })

    // The item-add guard rejects conflicts at the API boundary. Seed the same
    // unsafe item directly to prove sign-time evaluation is a second layer.
    await db.pools.migration.query(
      `INSERT INTO prescription_items (
         tenant_id, prescription_id, medication_id, medication_name, dose, route_code, frequency_code
       ) VALUES ($1, $2::uuid, $3::uuid, 'Synthetic tablet', '1 tablet', 'oral', 'daily')`,
      [tenantId, conflictId, medicationId],
    )
    const blocked = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${conflictId}/sign`, { reason })
    expect(blocked.statusCode).toBe(409)
    expect(blocked.json().code).toBe('PRESCRIPTION_CONTRAINDICATION')
    expect(body(await getJson(app, doctorJar, `/api/v1/tenant/prescriptions/${conflictId}`)).status).toBe('draft')

    const clearDraft = await postJson(app, doctorJar, '/api/v1/tenant/prescriptions', {
      patientId,
      encounterId: signedEncounterId,
    })
    expect(clearDraft.statusCode).toBe(201)
    const clearId = body(clearDraft).id!
    expect(
      (await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${clearId}/items`, {
        medicationId,
        medicationName: 'Synthetic tablet',
        dose: '1 tablet',
        routeCode: 'oral',
        frequencyCode: 'daily',
        reason,
      })).statusCode,
    ).toBe(200)
    const clearCheck = await postJson(
      app,
      doctorJar,
      `/api/v1/tenant/prescriptions/${clearId}/contraindication-checks`,
      { medicationId, reason },
    )
    expect(body(clearCheck).resultCode).toBe('clear')
    const signed = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${clearId}/sign`, { reason })
    expect(signed.statusCode).toBe(200)
    expect(body(signed).status).toBe('active')
    const lateItem = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${clearId}/items`, {
      medicationName: 'Late medicine',
      dose: '1',
      routeCode: 'oral',
      frequencyCode: 'daily',
      reason,
    })
    expect(lateItem.json().code).toBe('PRESCRIPTION_IMMUTABLE')

    const decisions = await getJson(app, doctorJar, `/api/v1/tenant/prescriptions/${clearId}/contraindication-checks`)
    expect(body(decisions).items?.length).toBeGreaterThanOrEqual(2)
  })

  it('records, verifies, and protects lab result versions', async () => {
    const order = await postJson(app, doctorJar, '/api/v1/tenant/lab-orders', {
      patientId,
      testName: 'Synthetic CBC',
      testCode: 'CBC',
    })
    expect(order.statusCode).toBe(201)
    const labOrderId = body(order).id!

    const preliminary = await postJson(app, doctorJar, '/api/v1/tenant/lab-results', {
      patientId,
      labOrderId,
      valueText: '12.4',
      unit: 'g/dL',
      flagCode: 'normal',
    })
    expect(preliminary.statusCode).toBe(201)
    const resultId = body(preliminary).id!
    expect(body(preliminary).status).toBe('preliminary')

    const verified = await postJson(app, doctorJar, `/api/v1/tenant/lab-results/${resultId}/verify`, { reason })
    expect(verified.statusCode).toBe(200)
    expect(body(verified)).toMatchObject({ status: 'verified' })
    expect(body(verified).verifiedAt).toBeTruthy()

    const secondVerify = await postJson(app, doctorJar, `/api/v1/tenant/lab-results/${resultId}/verify`, { reason })
    expect(secondVerify.statusCode).toBe(409)
    expect(secondVerify.json().code).toBe('LAB_RESULT_IMMUTABLE')

    const correction = await postJson(app, doctorJar, '/api/v1/tenant/lab-results', {
      patientId,
      labOrderId,
      valueText: '12.6',
      supersedesId: resultId,
    })
    expect(correction.statusCode).toBe(201)
    expect(body(correction)).toMatchObject({ status: 'preliminary', supersedesId: resultId })
    const list = await getJson(app, doctorJar, `/api/v1/tenant/lab-results?patientId=${patientId}`)
    expect((body(list).items ?? []).some((item) => item.id === resultId)).toBe(true)
    const foreignList = await getJson(app, otherTenantJar, `/api/v1/tenant/lab-results?patientId=${patientId}`)
    expect((body(foreignList).items ?? []).some((item) => item.id === resultId)).toBe(false)
  })

  it('serves only server-authorized, signed, and verified portal data', async () => {
    const me = await getJson(app, portalJar, '/api/v1/portal/me')
    expect(body(me).patients).toEqual([
      { patientId, tenantId, relationshipCode: 'self' },
    ])

    const forged = await getJson(app, portalJar, `/api/v1/portal/patients/${allergyPatientId}/summary`)
    expect(forged.statusCode).toBe(404)
    expect(forged.json().code).toBe('PORTAL_PATIENT_NOT_FOUND')

    const summary = await getJson(app, portalJar, `/api/v1/portal/patients/${patientId}/summary`)
    expect(summary.statusCode).toBe(200)
    expect(body(summary).patient).toMatchObject({ patientId })

    const instructions = await getJson(app, portalJar, `/api/v1/portal/patients/${patientId}/instructions`)
    const instructionItems = body(instructions).items ?? []
    expect(instructionItems.some((item) => item.body === 'Synthetic signed care plan')).toBe(true)
    expect(instructionItems.some((item) => String(item.body).includes('unsigned'))).toBe(false)

    const prescriptions = await getJson(app, portalJar, `/api/v1/portal/patients/${patientId}/prescriptions`)
    const portalPrescriptions = body(prescriptions).items ?? []
    expect(portalPrescriptions.length).toBeGreaterThanOrEqual(1)
    expect(portalPrescriptions.every((item) => item.status === 'active' || item.status === 'completed')).toBe(true)

    const labs = await getJson(app, portalJar, `/api/v1/portal/patients/${patientId}/labs`)
    const portalLabs = body(labs).items ?? []
    expect(portalLabs.some((item) => item.valueText === '7.1')).toBe(true)
    expect(portalLabs.some((item) => item.valueText === '8.8')).toBe(false)

    // A verified result that has been superseded by a newer correction must
    // not remain visible to the patient, even though it stays in the clinical
    // audit trail.
    const correctionOrder = await postJson(app, doctorJar, '/api/v1/tenant/lab-orders', {
      patientId,
      testName: 'Synthetic portal correction series',
    })
    expect(correctionOrder.statusCode).toBe(201)
    const correctionOrderId = body(correctionOrder).id!
    const original = await postJson(app, doctorJar, '/api/v1/tenant/lab-results', {
      patientId,
      labOrderId: correctionOrderId,
      valueText: '9.9',
    })
    expect(original.statusCode).toBe(201)
    expect(
      (await postJson(app, doctorJar, `/api/v1/tenant/lab-results/${body(original).id!}/verify`, { reason })).statusCode,
    ).toBe(200)
    const correction = await postJson(app, doctorJar, '/api/v1/tenant/lab-results', {
      patientId,
      labOrderId: correctionOrderId,
      valueText: '10.1',
      supersedesId: body(original).id!,
    })
    expect(correction.statusCode).toBe(201)
    expect(
      (await postJson(app, doctorJar, `/api/v1/tenant/lab-results/${body(correction).id!}/verify`, { reason })).statusCode,
    ).toBe(200)
    const correctedLabs = body(await getJson(app, portalJar, `/api/v1/portal/patients/${patientId}/labs`)).items ?? []
    expect(correctedLabs.some((item) => item.valueText === '10.1')).toBe(true)
    expect(correctedLabs.some((item) => item.valueText === '9.9')).toBe(false)

    const messages = await getJson(app, portalJar, `/api/v1/portal/patients/${patientId}/messages`)
    expect((body(messages).items ?? []).some((item) => item.body === 'Synthetic clinic message')).toBe(true)
    const sent = await postJson(app, portalJar, `/api/v1/portal/patients/${patientId}/messages`, {
      body: 'Synthetic patient reply',
    })
    expect(sent.statusCode).toBe(201)
    expect(body(sent).senderRole).toBe('patient')

    const billing = await getJson(app, portalJar, `/api/v1/portal/patients/${patientId}/billing`)
    expect(body(billing)).toMatchObject({ status: 'not_available', items: [] })
    expect(String(body(billing).message)).toContain('مرحلة لاحقة')

    const tenantBlocked = await getJson(app, portalJar, '/api/v1/tenant/context')
    expect(tenantBlocked.statusCode).toBe(403)
  })
})
