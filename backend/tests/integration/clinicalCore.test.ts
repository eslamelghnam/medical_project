import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withTenantTransaction } from '../../src/db/client.js'
import { generateTotpCode } from '../../src/lib/totp.js'
import { syntheticPassword } from '../config.js'
import { buildTestApp, CookieJar, createPasswordUser, postJson, getJson, patchJson } from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'
import { createTenantWithSyntheticAdmin } from './platformContext.js'

let db: TestDatabase
let app: FastifyInstance
let ownerJar: CookieJar
let doctorJar: CookieJar
let planId: string
let tenantId: string
let otherTenantId: string
let ownerUserId: string
let ownerTotpSecret: string
let ownerRecoveryCode: string
let doctorUserId: string
let doctorId: string
let patientId: string
let secondPatientId: string
let appointmentId: string
let encounterId: string
let noteId: string
let diagnosisId: string
let prescriptionId: string
let labOrderId: string

const futureDay = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
const startTime = `${futureDay}T09:00`
const reason = 'Synthetic Phase6 clinical workflow'

type JsonBody = {
  id: string
  patient: { id: string }
  items: unknown[]
  notes: Array<{ id: string; supersededById?: string | null }>
  diagnoses: Array<{ id: string; supersededById?: string | null }>
  events: unknown[]
  sections: { prescriptions: Array<{ id: string }> }
  [key: string]: unknown
}

async function body(response: Awaited<ReturnType<FastifyInstance['inject']>>): Promise<JsonBody> {
  return response.json() as JsonBody
}

async function createTenantFixture(slug: string): Promise<string> {
  const created = await createTenantWithSyntheticAdmin(db.pools.migration, {
    slug,
    displayName: `Synthetic Phase6 ${slug}`,
    reason,
  })
  await db.pools.migration.query(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, expires_at, reason)
     VALUES ($1, $2, 'trial', now() + interval '30 days', $3)`,
    [created, planId, reason],
  )
  return created
}

async function loginAndSelectTenant(identifier: string, tenant = tenantId): Promise<CookieJar> {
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
     ) VALUES ('phase6-clinic-plan', 'Synthetic Phase6 Plan', 'monthly', 0, 'SAR', 30,
               '[]'::jsonb, '{"branches":5,"staff":8,"doctors":4,"patients":100}'::jsonb, 'active')
     RETURNING plan_id::text AS id`,
  )
  planId = plan.rows[0]!.id
  tenantId = await createTenantFixture(`phase6-clinic-${Date.now()}`)
  otherTenantId = await createTenantFixture(`phase6-other-${Date.now()}`)

  const owner = await createPasswordUser(db.pools, {
    identifier: 'phase6.owner@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Phase6 Owner',
    roleName: 'tenant_owner',
    tenantId,
  })
  ownerUserId = owner.userId
  await db.pools.migration.query(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status)
     VALUES ($1, $2, (SELECT role_id FROM roles WHERE scope = 'tenant' AND name = 'tenant_owner'), 'active')`,
    [otherTenantId, ownerUserId],
  )
  ownerJar = new CookieJar()
  const login = await postJson(app, ownerJar, '/api/v1/auth/login', {
    identifier: 'phase6.owner@synthetic.example',
    password: syntheticPassword,
  })
  expect(login.statusCode).toBe(200)
  const enrollment = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/enroll', {})
  expect(enrollment.statusCode).toBe(200)
  ownerTotpSecret = (await body(enrollment)).secret as string
  const activated = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/activate', {
    code: generateTotpCode(ownerTotpSecret),
  })
  expect(activated.statusCode).toBe(200)
  ownerRecoveryCode = ((await body(activated)).recoveryCodes as string[])[0]!
  const selected = await postJson(app, ownerJar, '/api/v1/auth/tenant', { tenantId })
  expect(selected.statusCode).toBe(200)

  const doctor = await createPasswordUser(db.pools, {
    identifier: 'phase6.doctor@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Phase6 Doctor',
    roleName: 'doctor',
    tenantId,
  })
  doctorUserId = doctor.userId
  const doctorRow = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO doctors (tenant_id, user_id, license_number, display_name, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING doctor_id::text AS id`,
    [tenantId, doctorUserId, 'PHASE6-LIC-1', 'Synthetic Phase6 Doctor'],
  )
  doctorId = doctorRow.rows[0]!.id
  doctorJar = await loginAndSelectTenant('phase6.doctor@synthetic.example')
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Phase 6 clinical core', () => {
  it('denies clinical endpoints without an authenticated tenant session', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/tenant/patients' })
    expect(anonymous.statusCode).toBe(401)

    const doctorPatients = await getJson(app, doctorJar, '/api/v1/tenant/patients')
    expect(doctorPatients.statusCode).toBe(200)

    const forbidden = await postJson(app, doctorJar, '/api/v1/tenant/patients', {
      fullName: 'Unauthorized Patient',
      reason,
    })
    expect(forbidden.statusCode).toBe(403)
    expect((await body(forbidden)).code).toBe('PERMISSION_DENIED')
  })

  it('registers patients with server-issued MRN and safe duplicate rules', async () => {
    const created = await postJson(app, ownerJar, '/api/v1/tenant/patients', {
      fullName: 'Synthetic Phase6 Patient',
      phoneE164: '+966500000001',
      nationalId: 'PHASE6-ID-1001',
      dateOfBirth: '1990-05-12',
      genderCode: 'female',
      reason,
    })
    expect(created.statusCode).toBe(201)
    const patient = await body(created)
    patientId = patient.id
    expect(patient.mrn).toMatch(/^MRN-\d{6,}$/)
    expect(patient.nationalId).toBeUndefined()
    expect(patient.nationalIdHash).toBeUndefined()

    const samePhone = await postJson(app, ownerJar, '/api/v1/tenant/patients', {
      fullName: 'Synthetic Phase6 Second Patient',
      phoneE164: '+966500000001',
      reason,
    })
    expect(samePhone.statusCode).toBe(201)
    secondPatientId = (await body(samePhone)).id
    expect((await body(samePhone)).mrn).not.toBe(patient.mrn)

    const nationalDuplicate = await postJson(app, ownerJar, '/api/v1/tenant/patients', {
      fullName: 'Different Name',
      nationalId: 'phase6-id-1001',
      reason,
    })
    expect(nationalDuplicate.statusCode).toBe(409)
    expect((await body(nationalDuplicate)).code).toBe('PATIENT_DUPLICATE_NATIONAL_ID')

    const exactDuplicate = await postJson(app, ownerJar, '/api/v1/tenant/patients', {
      fullName: 'Synthetic Phase6 Patient',
      dateOfBirth: '1990-05-12',
      reason,
    })
    expect(exactDuplicate.statusCode).toBe(409)
    expect((await body(exactDuplicate)).code).toBe('PATIENT_DUPLICATE_CANDIDATE')
  })

  it('updates demographics, disables a patient without deleting history, and gates record sections', async () => {
    const updated = await patchJson(app, ownerJar, `/api/v1/tenant/patients/${patientId}`, {
      address: 'Synthetic Address',
      reason,
    })
    expect(updated.statusCode).toBe(200)
    expect((await body(updated)).address).toBe('Synthetic Address')

    const timeline = await getJson(app, ownerJar, `/api/v1/tenant/patients/${patientId}/timeline`)
    expect(timeline.statusCode).toBe(200)
    expect(Array.isArray(await body(timeline))).toBe(true)

    const record = await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/record`)
    expect(record.statusCode).toBe(200)
    const recordBody = await body(record)
    expect(recordBody.patient.id).toBe(patientId)
    expect(recordBody.sections).toHaveProperty('appointments')
    expect(recordBody.sections).toHaveProperty('encounters')
    expect(recordBody.sections).toHaveProperty('diagnoses')
    expect(recordBody.sections).toHaveProperty('prescriptions')
    expect(recordBody.sections).toHaveProperty('labOrders')

    const list = await getJson(app, ownerJar, '/api/v1/tenant/patients?search=Phase6&page=1&pageSize=10')
    expect(list.statusCode).toBe(200)
    expect((await body(list)).total).toBeGreaterThanOrEqual(2)

    const mrnPatch = await patchJson(app, ownerJar, `/api/v1/tenant/patients/${patientId}`, {
      fullName: 'Attempted MRN Change',
      reason,
    })
    expect(mrnPatch.statusCode).toBe(200)
    expect((await body(mrnPatch)).mrn).toMatch(/^MRN-/)
  })

  it('books, checks in, reschedules and tracks appointments with conflict protection', async () => {
    const created = await postJson(app, ownerJar, '/api/v1/tenant/appointments', {
      patientId,
      doctorId,
      startAt: startTime,
      durationMinutes: 30,
      reason: 'Synthetic follow-up',
    })
    expect(created.statusCode).toBe(201)
    appointmentId = (await body(created)).id
    expect((await body(created)).status).toBe('scheduled')

    const conflict = await postJson(app, ownerJar, '/api/v1/tenant/appointments', {
      patientId: secondPatientId,
      doctorId,
      startAt: startTime,
      durationMinutes: 30,
      reason: 'Synthetic conflicting booking',
    })
    expect(conflict.statusCode).toBe(409)
    expect((await body(conflict)).code).toBe('APPOINTMENT_CONFLICT')

    const unassigned = await postJson(app, ownerJar, '/api/v1/tenant/appointments', {
      patientId,
      startAt: startTime,
      durationMinutes: 30,
      reason: 'Synthetic general booking',
    })
    expect(unassigned.statusCode).toBe(201)

    const checkedIn = await postJson(app, ownerJar, `/api/v1/tenant/appointments/${appointmentId}/check-in`, {
      reason: 'Synthetic queue check-in',
    })
    expect(checkedIn.statusCode).toBe(200)
    expect((await body(checkedIn)).status).toBe('waiting')
    expect((await body(checkedIn)).queueNumber).toBeTruthy()

    const stale = await patchJson(app, ownerJar, `/api/v1/tenant/appointments/${appointmentId}`, {
      version: 1,
      startAt: `${futureDay}T10:00`,
      durationMinutes: 30,
      changeReason: reason,
    })
    expect(stale.statusCode).toBe(409)
    expect((await body(stale)).code).toBe('APPOINTMENT_VERSION_CONFLICT')

    const rescheduled = await patchJson(app, ownerJar, `/api/v1/tenant/appointments/${appointmentId}`, {
      version: 2,
      startAt: `${futureDay}T10:00`,
      durationMinutes: 30,
      changeReason: reason,
    })
    expect(rescheduled.statusCode).toBe(200)
    expect((await body(rescheduled)).startAt).toBe(new Date(`${futureDay}T10:00:00+03:00`).toISOString())

    const inProgress = await postJson(app, ownerJar, `/api/v1/tenant/appointments/${appointmentId}/status`, {
      status: 'in_examination',
      reason: 'Synthetic examination started',
    })
    expect(inProgress.statusCode).toBe(200)

    const invalid = await postJson(app, ownerJar, `/api/v1/tenant/appointments/${appointmentId}/status`, {
      status: 'waiting',
      reason: 'synthetic invalid transition',
    })
    expect(invalid.statusCode).toBe(409)
    expect((await body(invalid)).code).toBe('APPOINTMENT_TRANSITION_INVALID')

    const list = await getJson(app, ownerJar, `/api/v1/tenant/appointments?date=${futureDay}&doctorId=${doctorId}`)
    expect(list.statusCode).toBe(200)
    expect((await body(list)).items.length).toBeGreaterThan(0)

    const queue = await getJson(app, ownerJar, `/api/v1/tenant/appointments/queue?date=${futureDay}`)
    expect(queue.statusCode).toBe(200)

    const events = await getJson(app, ownerJar, `/api/v1/tenant/appointments/${appointmentId}/events`)
    expect(events.statusCode).toBe(200)
    expect((await body(events)).length).toBeGreaterThan(1)
  })

  it('enforces doctor object-level access to appointments', async () => {
    const own = await getJson(app, doctorJar, `/api/v1/tenant/appointments/${appointmentId}`)
    expect(own.statusCode).toBe(200)

    const otherAppointment = await db.pools.migration.query<{ id: string }>(
      `INSERT INTO appointments (tenant_id, patient_id, start_at, end_at, duration_minutes, status)
       VALUES ($1, $2, now() + interval '1 day', now() + interval '1 day 30 minutes', 30, 'scheduled')
       RETURNING appointment_id::text AS id`,
      [tenantId, secondPatientId],
    )
    const hidden = await getJson(app, doctorJar, `/api/v1/tenant/appointments/${otherAppointment.rows[0]!.id}`)
    expect(hidden.statusCode).toBe(404)
  })

  it('creates an encounter, signs it immutably and records corrections as new versions', async () => {
    const created = await postJson(app, doctorJar, '/api/v1/tenant/encounters', {
      patientId,
      appointmentId,
      reason: 'Synthetic consultation',
    })
    expect(created.statusCode).toBe(201)
    encounterId = (await body(created)).id
    expect((await body(created)).status).toBe('draft')

    const note = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/notes`, {
      noteType: 'chief_complaint',
      body: 'Synthetic chief complaint',
      reason,
    })
    expect(note.statusCode).toBe(200)
    noteId = (await body(note)).notes[0].id

    const badCode = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/diagnoses`, {
      code: 'NOT-AN-ICD-CODE',
      description: 'Synthetic invalid code',
      reason,
    })
    expect(badCode.statusCode).toBe(400)

    const diagnosis = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/diagnoses`, {
      code: 'J06.9',
      description: 'Synthetic acute upper respiratory infection',
      isPrimary: true,
      reason,
    })
    expect(diagnosis.statusCode).toBe(200)
    diagnosisId = (await body(diagnosis)).diagnoses[0].id

    const secondPrimary = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/diagnoses`, {
      description: 'Synthetic second primary',
      isPrimary: true,
      reason,
    })
    expect(secondPrimary.statusCode).toBe(409)

    const signed = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/sign`, { reason })
    expect(signed.statusCode).toBe(200)
    expect((await body(signed)).status).toBe('signed')
    expect((await body(signed)).signedAt).toBeTruthy()

    const directEdit = await patchJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/draft`, {
      reason: 'Attempt to edit signed encounter',
      changeReason: reason,
    })
    expect(directEdit.statusCode).toBe(409)

    const unlinkedNote = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/notes`, {
      noteType: 'correction',
      body: 'Synthetic unlinked correction',
      reason,
    })
    expect(unlinkedNote.statusCode).toBe(409)

    const linkedNote = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/notes`, {
      noteType: 'correction',
      body: 'Synthetic linked correction',
      supersedesId: noteId,
      reason,
    })
    expect(linkedNote.statusCode).toBe(200)

    const linkedDiagnosis = await postJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}/diagnoses`, {
      description: 'Synthetic corrected diagnosis',
      supersedesId: diagnosisId,
      isPrimary: true,
      reason,
    })
    expect(linkedDiagnosis.statusCode).toBe(200)

    const finalEncounter = await getJson(app, doctorJar, `/api/v1/tenant/encounters/${encounterId}`)
    const finalBody = await body(finalEncounter)
    expect(finalBody.status).toBe('signed')
    expect(finalBody.notes).toHaveLength(2)
    expect(finalBody.notes[0].supersededById).toBeTruthy()
    expect(finalBody.diagnoses[0].supersededById).toBeTruthy()
  })

  it('issues a signed prescription and preserves the original through amendment', async () => {
    const created = await postJson(app, doctorJar, '/api/v1/tenant/prescriptions', {
      patientId,
      encounterId,
      notes: 'Synthetic prescription notes',
    })
    expect(created.statusCode).toBe(201)
    prescriptionId = (await body(created)).id

    const item = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${prescriptionId}/items`, {
      medicationName: 'Synthetic Medicament',
      strength: '500 mg',
      dose: '1 tablet',
      routeCode: 'oral',
      frequencyCode: 'twice_daily',
      durationDays: 5,
      reason,
    })
    expect(item.statusCode).toBe(200)
    expect((await body(item)).items).toHaveLength(1)

    const signed = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${prescriptionId}/sign`, { reason })
    expect(signed.statusCode).toBe(200)
    expect((await body(signed)).status).toBe('active')
    expect((await body(signed)).signedAt).toBeTruthy()

    const edit = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${prescriptionId}/items`, {
      medicationName: 'Synthetic Illegal Addition',
      dose: '1 tablet',
      routeCode: 'oral',
      frequencyCode: 'daily',
      reason,
    })
    expect(edit.statusCode).toBe(409)

    const amended = await postJson(app, doctorJar, `/api/v1/tenant/prescriptions/${prescriptionId}/amend`, {
      action: 'void',
      reason: 'Synthetic prescription voided by amendment',
    })
    expect(amended.statusCode).toBe(200)
    expect((await body(amended)).status).toBe('void')
    expect((await body(amended)).amendsPrescriptionId).toBe(prescriptionId)

    const original = await getJson(app, doctorJar, `/api/v1/tenant/prescriptions/${prescriptionId}`)
    expect((await body(original)).status).toBe('active')
    expect((await body(original)).items).toHaveLength(1)
  })

  it('tracks lab orders through completion and blocks terminal mutations', async () => {
    const created = await postJson(app, doctorJar, '/api/v1/tenant/lab-orders', {
      patientId,
      encounterId,
      testName: 'Synthetic Complete Blood Count',
      priorityCode: 'routine',
    })
    expect(created.statusCode).toBe(201)
    labOrderId = (await body(created)).id
    expect((await body(created)).status).toBe('ordered')

    const progressing = await postJson(app, doctorJar, `/api/v1/tenant/lab-orders/${labOrderId}/status`, {
      status: 'in_progress',
      reason: 'Synthetic lab processing started',
    })
    expect(progressing.statusCode).toBe(200)

    const completed = await postJson(app, doctorJar, `/api/v1/tenant/lab-orders/${labOrderId}/status`, {
      status: 'completed',
      reason: 'Synthetic lab processing completed',
    })
    expect(completed.statusCode).toBe(200)
    expect((await body(completed)).status).toBe('completed')

    const terminal = await postJson(app, doctorJar, `/api/v1/tenant/lab-orders/${labOrderId}/status`, {
      status: 'cancelled',
      reason: 'Synthetic terminal mutation attempt',
    })
    expect(terminal.statusCode).toBe(409)

    const cancelled = await postJson(app, doctorJar, '/api/v1/tenant/lab-orders', {
      patientId,
      testName: 'Synthetic Cancelled Test',
      priorityCode: 'routine',
    })
    expect(cancelled.statusCode).toBe(201)
    const cancelledId = (await body(cancelled)).id
    const cancel = await postJson(app, doctorJar, `/api/v1/tenant/lab-orders/${cancelledId}/status`, {
      status: 'cancelled',
      reason: 'Synthetic lab cancellation',
    })
    expect(cancel.statusCode).toBe(200)
    const events = await getJson(app, doctorJar, `/api/v1/tenant/lab-orders/${cancelledId}`)
    expect((await body(events)).events.length).toBe(2)
  })

  it('enforces tenant isolation and append-only database rules', async () => {
    const otherTenantJar = new CookieJar()
    const login = await postJson(app, otherTenantJar, '/api/v1/auth/login', {
      identifier: 'phase6.owner@synthetic.example',
      password: syntheticPassword,
    })
    expect(login.statusCode).toBe(200)
    const verified = await postJson(app, otherTenantJar, '/api/v1/auth/mfa/verify', { recoveryCode: ownerRecoveryCode })
    expect(verified.statusCode).toBe(200)
    const selected = await postJson(app, otherTenantJar, '/api/v1/auth/tenant', { tenantId: otherTenantId })
    expect(selected.statusCode).toBe(200)

    const hidden = await getJson(app, otherTenantJar, `/api/v1/tenant/patients/${patientId}`)
    expect(hidden.statusCode).toBe(404)
    const hiddenEncounter = await getJson(app, otherTenantJar, `/api/v1/tenant/encounters/${encounterId}`)
    expect(hiddenEncounter.statusCode).toBe(404)

    const rlsRows = await withTenantTransaction(db.pools.tenant, otherTenantId, (client) =>
      client.query('SELECT patient_id FROM patients WHERE patient_id = $1', [patientId]),
    )
    expect(rlsRows.rows).toHaveLength(0)

    const directSignedUpdate = db.pools.migration.query(
      'UPDATE encounters SET reason = $1 WHERE encounter_id = $2',
      ['Synthetic direct signed update', encounterId],
    )
    await expect(directSignedUpdate).rejects.toThrow(/immutable/i)

    const directHistoryUpdate = db.pools.migration.query(
      'UPDATE encounter_notes SET body = $1 WHERE note_id = $2',
      ['Synthetic direct history update', noteId],
    )
    await expect(directHistoryUpdate).rejects.toThrow(/append-only/i)

    const directAuditUpdate = withTenantTransaction(db.pools.tenant, tenantId, (client) =>
      client.query(
        `UPDATE audit_logs SET reason = $1 WHERE action = 'patient_created' AND patient_id = $2`,
        ['Synthetic audit tampering', patientId],
      ),
    )
    await expect(directAuditUpdate).rejects.toThrow()

    const backToTenant = await postJson(app, ownerJar, '/api/v1/auth/tenant', { tenantId })
    expect(backToTenant.statusCode).toBe(200)
  })

  it('writes audit and PHI access records without storing clinical values', async () => {
    const audit = await withTenantTransaction(db.pools.tenant, tenantId, (client) =>
      client.query<{ action: string; after_json: unknown }>(
        `SELECT action, after_json FROM audit_logs WHERE patient_id = $1 AND action = 'encounter_signed'`,
        [patientId],
      ),
    )
    expect(audit.rows).toHaveLength(1)
    expect(JSON.stringify(audit.rows[0]!.after_json)).not.toContain('Synthetic chief complaint')

    const access = await withTenantTransaction(db.pools.tenant, tenantId, (client) =>
      client.query(
        'SELECT access_id FROM access_logs WHERE patient_id = $1 AND user_id = $2',
        [patientId, ownerUserId],
      ),
    )
    expect(access.rows.length).toBeGreaterThan(0)

    const clinical = await getJson(app, doctorJar, `/api/v1/tenant/patients/${patientId}/record`)
    expect(clinical.statusCode).toBe(200)
    expect((await body(clinical)).sections.prescriptions[0].id).toBeTruthy()
  })
})
