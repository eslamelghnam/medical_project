import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withTenantTransaction } from '../../src/db/client.js'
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

type InjectResponse = Awaited<ReturnType<FastifyInstance['inject']>>
type Problem = { code?: string; message?: string; statusCode?: number }
type TimelineEntry = { kind: string; id: string; at: string | null; label: string }
type PatientRecord = {
  patient: { id: string }
  sections: {
    appointments?: Array<{ id: string }>
    encounters?: Array<{ id: string }>
    labOrders?: Array<{ id: string }>
    allergies?: Array<{ id: string }>
    documents?: Array<{ id: string }>
  }
  timeline: TimelineEntry[]
}
type LabOrder = { id: string; status: string; events: Array<{ id: string; toStatus: string }> }
type Appointment = { id: string; status: string; version: number; queueNumber: string | null }
type Encounter = { id: string; status: string }
type OpenApiSpec = {
  components?: { schemas?: Record<string, unknown> }
  paths: Record<
    string,
    Record<
      string,
      {
        responses?: Record<
          string,
          { content?: Record<string, { schema?: Record<string, unknown> }> }
        >
      }
    >
  >
}

let db: TestDatabase
let app: FastifyInstance
let ownerJar: CookieJar
let doctorAJar: CookieJar
let doctorBJar: CookieJar
let ownerTotpSecret: string
let tenantId: string
let otherTenantId: string
let planId: string
let doctorAId: string
let otherDoctorId: string
let patientId: string

const reason = 'Synthetic clinical hardening fixture'
const futureDay = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
const localTime = (hour: number): string => `${futureDay}T${String(hour).padStart(2, '0')}:00`

function json<T>(response: InjectResponse): T {
  return response.json() as T
}

async function createTenantFixture(slug: string): Promise<string> {
  const created = await createTenantWithSyntheticAdmin(db.pools.migration, {
    slug,
    displayName: `Synthetic Hardening ${slug}`,
    reason,
  })
  await db.pools.migration.query(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, expires_at, reason)
     VALUES ($1, $2, 'trial', now() + interval '30 days', $3)`,
    [created, planId, reason],
  )
  return created
}

async function login(identifier: string): Promise<CookieJar> {
  const jar = new CookieJar()
  const loginResponse = await postJson(app, jar, '/api/v1/auth/login', {
    identifier,
    password: syntheticPassword,
  })
  expect(loginResponse.statusCode).toBe(200)
  const selected = await postJson(app, jar, '/api/v1/auth/tenant', { tenantId })
  expect(selected.statusCode).toBe(200)
  return jar
}

async function createDoctor(identifier: string, tenant: string, license: string): Promise<string> {
  const user = await createPasswordUser(db.pools, {
    identifier,
    password: syntheticPassword,
    fullName: `Synthetic ${license}`,
    roleName: 'doctor',
    tenantId: tenant,
  })
  const result = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO doctors (tenant_id, user_id, license_number, display_name, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING doctor_id::text AS id`,
    [tenant, user.userId, license, `Synthetic ${license}`],
  )
  return result.rows[0]!.id
}

async function createPatient(fullName: string, dateOfBirth?: string): Promise<InjectResponse> {
  return postJson(app, ownerJar, '/api/v1/tenant/patients', {
    fullName,
    ...(dateOfBirth ? { dateOfBirth } : {}),
    reason,
  })
}

beforeAll(async () => {
  db = await startTestDatabase()
  app = await buildTestApp(db.pools)

  const plan = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO subscription_plans (
       code, name, billing_interval, price_minor, currency_code, trial_days, features_json, limits_json, status
     ) VALUES ($1, $2, 'monthly', 0, 'SAR', 30, '[]'::jsonb, '{"patients":100}'::jsonb, 'active')
     RETURNING plan_id::text AS id`,
    [`hardening-plan-${Date.now()}`, 'Synthetic Hardening Plan'],
  )
  planId = plan.rows[0]!.id
  tenantId = await createTenantFixture(`hardening-${Date.now()}`)
  otherTenantId = await createTenantFixture(`hardening-other-${Date.now()}`)
  await db.pools.migration.query('UPDATE tenants SET owner_clinician_enabled = true WHERE tenant_id = $1', [tenantId])

  await createPasswordUser(db.pools, {
    identifier: 'hardening.owner@synthetic.example',
    password: syntheticPassword,
    fullName: 'Synthetic Hardening Owner',
    roleName: 'tenant_owner',
    tenantId,
  })
  ownerJar = new CookieJar()
  const ownerLogin = await postJson(app, ownerJar, '/api/v1/auth/login', {
    identifier: 'hardening.owner@synthetic.example',
    password: syntheticPassword,
  })
  expect(ownerLogin.statusCode).toBe(200)
  const enrolled = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/enroll', {})
  expect(enrolled.statusCode).toBe(200)
  ownerTotpSecret = json<{ secret: string }>(enrolled).secret
  const activated = await postJson(app, ownerJar, '/api/v1/auth/mfa/totp/activate', {
    code: generateTotpCode(ownerTotpSecret),
  })
  expect(activated.statusCode).toBe(200)
  const selected = await postJson(app, ownerJar, '/api/v1/auth/tenant', { tenantId })
  expect(selected.statusCode).toBe(200)

  doctorAId = await createDoctor('hardening.doctor-a@synthetic.example', tenantId, 'HARD-LIC-A')
  await createDoctor('hardening.doctor-b@synthetic.example', tenantId, 'HARD-LIC-B')
  otherDoctorId = await createDoctor('hardening.doctor-other@synthetic.example', otherTenantId, 'HARD-LIC-OTHER')
  doctorAJar = await login('hardening.doctor-a@synthetic.example')
  doctorBJar = await login('hardening.doctor-b@synthetic.example')

  const patient = await createPatient('Synthetic Hardening Patient')
  expect(patient.statusCode).toBe(201)
  patientId = json<{ id: string }>(patient).id
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Phase 6 clinical hardening', () => {
  it('filters patient timelines and medical-file sections by clinician ownership', async () => {
    const appointment = await postJson(app, ownerJar, '/api/v1/tenant/appointments', {
      patientId,
      doctorId: doctorAId,
      startAt: localTime(9),
      durationMinutes: 30,
    })
    expect(appointment.statusCode).toBe(201)

    const labA = await postJson(app, doctorAJar, '/api/v1/tenant/lab-orders', {
      patientId,
      testName: 'Synthetic doctor A laboratory test',
    })
    const labB = await postJson(app, doctorBJar, '/api/v1/tenant/lab-orders', {
      patientId,
      testName: 'Synthetic doctor B laboratory test',
    })
    expect(labA.statusCode).toBe(201)
    expect(labB.statusCode).toBe(201)
    const labAId = json<{ id: string }>(labA).id
    const labBId = json<{ id: string }>(labB).id

    const encounterA = await postJson(app, doctorAJar, '/api/v1/tenant/encounters', {
      patientId,
      appointmentId: json<{ id: string }>(appointment).id,
    })
    const encounterB = await postJson(app, doctorBJar, '/api/v1/tenant/encounters', { patientId })
    expect(encounterA.statusCode).toBe(201)
    expect(encounterB.statusCode).toBe(201)
    const noteA = await postJson(app, doctorAJar, `/api/v1/tenant/encounters/${json<{ id: string }>(encounterA).id}/notes`, {
      noteType: 'note',
      body: 'Synthetic doctor A clinical note',
      reason,
    })
    const noteB = await postJson(app, doctorBJar, `/api/v1/tenant/encounters/${json<{ id: string }>(encounterB).id}/notes`, {
      noteType: 'note',
      body: 'Synthetic doctor B clinical note',
      reason,
    })
    expect(noteA.statusCode).toBe(200)
    expect(noteB.statusCode).toBe(200)

    const allergyA = await postJson(app, doctorAJar, `/api/v1/tenant/patients/${patientId}/allergies`, {
      substance: 'Synthetic doctor A allergen',
      severityCode: 'severe',
      reason,
    })
    const allergyB = await postJson(app, doctorBJar, `/api/v1/tenant/patients/${patientId}/allergies`, {
      substance: 'Synthetic doctor B allergen',
      severityCode: 'moderate',
      reason,
    })
    expect(allergyA.statusCode).toBe(201)
    expect(allergyB.statusCode).toBe(201)
    const allergyAId = json<{ id: string }>(allergyA).id
    const allergyBId = json<{ id: string }>(allergyB).id

    const document = await postJson(app, ownerJar, `/api/v1/tenant/patients/${patientId}/documents`, {
      storageBucket: 'eyadaty-private-synthetic',
      storageKey: `hardening/${tenantId}/ownership.txt`,
      mimeType: 'text/plain',
      sizeBytes: 64,
      checksumSha256: '0'.repeat(64),
      categoryCode: 'other',
      title: 'Synthetic ownership document',
      reason,
    })
    expect(document.statusCode).toBe(201)
    const documentId = json<{ id: string }>(document).id

    const ownerTimeline = json<TimelineEntry[]>(await getJson(app, ownerJar, `/api/v1/tenant/patients/${patientId}/timeline`))
    expect(ownerTimeline.map((entry) => entry.id)).toEqual(expect.arrayContaining([labAId, labBId]))

    const doctorTimeline = json<TimelineEntry[]>(await getJson(app, doctorAJar, `/api/v1/tenant/patients/${patientId}/timeline`))
    expect(doctorTimeline.map((entry) => entry.id)).toContain(labAId)
    expect(doctorTimeline.map((entry) => entry.id)).not.toContain(labBId)
    expect(doctorTimeline.every((entry) => typeof entry.id === 'string' && 'entityId' in entry === false)).toBe(true)

    const doctorRecord = json<PatientRecord>(await getJson(app, doctorAJar, `/api/v1/tenant/patients/${patientId}/record`))
    expect(doctorRecord.patient.id).toBe(patientId)
    expect(doctorRecord.sections.labOrders?.map((order) => order.id)).toContain(labAId)
    expect(doctorRecord.sections.labOrders?.map((order) => order.id)).not.toContain(labBId)
    expect(doctorRecord.sections.encounters?.map((encounter) => encounter.id)).toContain(json<{ id: string }>(encounterA).id)
    expect(doctorRecord.sections.encounters?.map((encounter) => encounter.id)).not.toContain(json<{ id: string }>(encounterB).id)

    const doctorBTimeline = json<TimelineEntry[]>(
      await getJson(app, doctorBJar, `/api/v1/tenant/patients/${patientId}/timeline`),
    )
    const doctorBRecord = json<PatientRecord>(await getJson(app, doctorBJar, `/api/v1/tenant/patients/${patientId}/record`))
    expect(doctorTimeline.map((entry) => entry.id)).toEqual(expect.arrayContaining([allergyAId, allergyBId, documentId]))
    expect(doctorBTimeline.map((entry) => entry.id)).toEqual(expect.arrayContaining([allergyAId, allergyBId, documentId]))
    expect(doctorRecord.sections.allergies?.map((item) => item.id) ?? []).toEqual(expect.arrayContaining([allergyAId, allergyBId]))
    expect(doctorRecord.sections.documents?.map((item) => item.id) ?? []).toContain(documentId)
    expect(doctorBRecord.sections.allergies?.map((item) => item.id) ?? []).toEqual(expect.arrayContaining([allergyAId, allergyBId]))
    expect(doctorBRecord.sections.documents?.map((item) => item.id) ?? []).toContain(documentId)

    const hiddenLab = await getJson(app, doctorAJar, `/api/v1/tenant/lab-orders/${labBId}`)
    expect(hiddenLab.statusCode).toBe(404)
    const hiddenEncounter = await getJson(app, doctorAJar, `/api/v1/tenant/encounters/${json<{ id: string }>(encounterB).id}`)
    expect(hiddenEncounter.statusCode).toBe(404)

    const ownerRecord = json<PatientRecord>(await getJson(app, ownerJar, `/api/v1/tenant/patients/${patientId}/record`))
    expect(ownerRecord.sections.labOrders?.map((order) => order.id)).toEqual(expect.arrayContaining([labAId, labBId]))
  })

  it('serializes appointment transitions, keeps check-in idempotent and prevents duplicate encounters', async () => {
    const created = await postJson(app, ownerJar, '/api/v1/tenant/appointments', {
      patientId,
      doctorId: doctorAId,
      startAt: localTime(10),
      durationMinutes: 30,
    })
    expect(created.statusCode).toBe(201)
    const id = json<Appointment>(created).id

    const firstCheckIn = await postJson(app, ownerJar, `/api/v1/tenant/appointments/${id}/check-in`, {
      reason: 'Synthetic queue check-in',
    })
    expect(firstCheckIn.statusCode).toBe(200)
    const checkedIn = json<Appointment>(firstCheckIn)
    expect(checkedIn.status).toBe('waiting')
    expect(checkedIn.queueNumber).toBeTruthy()

    const secondCheckIn = await postJson(app, ownerJar, `/api/v1/tenant/appointments/${id}/check-in`, {
      reason: 'Synthetic duplicate check-in',
    })
    expect(secondCheckIn.statusCode).toBe(200)
    expect(json<Appointment>(secondCheckIn)).toEqual(checkedIn)

    const events = json<Array<{ reason: string }>>(await getJson(app, ownerJar, `/api/v1/tenant/appointments/${id}/events`))
    expect(events).toHaveLength(2)
    expect(events.some((event) => event.reason === 'appointment_created')).toBe(true)

    const invalid = await postJson(app, ownerJar, `/api/v1/tenant/appointments/${id}/status`, {
      status: 'completed',
      reason: 'Synthetic invalid transition',
    })
    expect(invalid.statusCode).toBe(409)
    expect(json<Problem>(invalid).code).toBe('APPOINTMENT_TRANSITION_INVALID')

    const encounter = await postJson(app, doctorAJar, '/api/v1/tenant/encounters', {
      patientId,
      appointmentId: id,
    })
    expect(encounter.statusCode).toBe(201)
    const afterEncounter = json<Appointment>(await getJson(app, ownerJar, `/api/v1/tenant/appointments/${id}`))
    expect(afterEncounter.status).toBe('in_examination')
    expect(afterEncounter.version).toBe(checkedIn.version + 1)

    const duplicate = await postJson(app, ownerJar, '/api/v1/tenant/encounters', {
      patientId,
      appointmentId: id,
    })
    expect(duplicate.statusCode).toBe(409)
    expect(json<Problem>(duplicate).code).toBe('ENCOUNTER_ALREADY_EXISTS')
    expect(json<Appointment>(await getJson(app, ownerJar, `/api/v1/tenant/appointments/${id}`))).toEqual(afterEncounter)
    expect(await getJson(app, ownerJar, `/api/v1/tenant/appointments/${id}/events`)).toHaveProperty('statusCode', 200)
  })

  it('enforces doctor ownership and terminal states on lab orders', async () => {
    const created = await postJson(app, doctorAJar, '/api/v1/tenant/lab-orders', {
      patientId,
      testName: 'Synthetic owned laboratory test',
    })
    expect(created.statusCode).toBe(201)
    const id = json<{ id: string }>(created).id

    const otherList = json<{ items: Array<{ id: string }> }>(
      await getJson(app, doctorBJar, `/api/v1/tenant/lab-orders?patientId=${patientId}`),
    )
    expect(otherList.items.map((item) => item.id)).not.toContain(id)
    expect((await getJson(app, doctorBJar, `/api/v1/tenant/lab-orders/${id}`)).statusCode).toBe(404)
    const otherTransition = await postJson(app, doctorBJar, `/api/v1/tenant/lab-orders/${id}/status`, {
      status: 'in_progress',
      reason: 'Synthetic foreign lab transition',
    })
    expect(otherTransition.statusCode).toBe(404)

    const inProgress = await postJson(app, doctorAJar, `/api/v1/tenant/lab-orders/${id}/status`, {
      status: 'in_progress',
      reason: 'Synthetic lab processing started',
    })
    expect(inProgress.statusCode).toBe(200)
    const completed = await postJson(app, doctorAJar, `/api/v1/tenant/lab-orders/${id}/status`, {
      status: 'completed',
      reason: 'Synthetic lab processing completed',
    })
    expect(completed.statusCode).toBe(200)
    const terminal = await postJson(app, doctorAJar, `/api/v1/tenant/lab-orders/${id}/status`, {
      status: 'cancelled',
      reason: 'Synthetic terminal lab mutation',
    })
    expect(terminal.statusCode).toBe(409)
    expect(json<Problem>(terminal).code).toBe('LAB_ORDER_TRANSITION_INVALID')

    const detail = json<LabOrder>(await getJson(app, doctorAJar, `/api/v1/tenant/lab-orders/${id}`))
    expect(detail.status).toBe('completed')
    expect(detail.events).toHaveLength(3)
  })

  it('requires duplicate review for normalized names without a date of birth', async () => {
    const first = await createPatient('أحمد   عبد الله')
    expect(first.statusCode).toBe(201)
    const firstPayload = json<{ id: string; mrn: string }>(first)

    const duplicate = await createPatient('احمد عبد الله')
    expect(duplicate.statusCode).toBe(409)
    const problem = json<Problem>(duplicate)
    expect(problem.code).toBe('DUPLICATE_REVIEW_REQUIRED')
    expect(JSON.stringify(problem)).not.toContain(firstPayload.mrn)
    expect(JSON.stringify(problem)).not.toContain(firstPayload.id)

    const dated = await createPatient('Synthetic Exact Duplicate', '1990-05-12')
    expect(dated.statusCode).toBe(201)
    const exact = await createPatient('Synthetic Exact Duplicate', '1990-05-12')
    expect(exact.statusCode).toBe(409)
    expect(json<Problem>(exact).code).toBe('PATIENT_DUPLICATE_CANDIDATE')
  })

  it('requires a recent authentication before clinical signatures', async () => {
    const doctorEncounter = await postJson(app, doctorAJar, '/api/v1/tenant/encounters', {
      patientId,
      reason: 'Synthetic freshness encounter',
    })
    expect(doctorEncounter.statusCode).toBe(201)
    const doctorEncounterId = json<Encounter>(doctorEncounter).id
    const note = await postJson(app, doctorAJar, `/api/v1/tenant/encounters/${doctorEncounterId}/notes`, {
      noteType: 'note',
      body: 'Synthetic note before signing',
      reason,
    })
    expect(note.statusCode).toBe(200)

    await setSessionTimestamps(db.pools, doctorAJar, { createdAt: new Date(Date.now() - 31 * 60 * 1000) })
    const staleDoctorSign = await postJson(app, doctorAJar, `/api/v1/tenant/encounters/${doctorEncounterId}/sign`, { reason })
    expect(staleDoctorSign.statusCode).toBe(403)
    expect(json<Problem>(staleDoctorSign).code).toBe('RECENT_AUTHENTICATION_REQUIRED')

    await setSessionTimestamps(db.pools, doctorAJar, { createdAt: new Date() })
    const freshDoctorSign = await postJson(app, doctorAJar, `/api/v1/tenant/encounters/${doctorEncounterId}/sign`, { reason })
    expect(freshDoctorSign.statusCode).toBe(200)

    const ownerEncounter = await postJson(app, ownerJar, '/api/v1/tenant/encounters', {
      patientId,
      reason: 'Synthetic owner clinician encounter',
    })
    expect(ownerEncounter.statusCode).toBe(201)
    const ownerEncounterId = json<Encounter>(ownerEncounter).id
    const ownerNote = await postJson(app, ownerJar, `/api/v1/tenant/encounters/${ownerEncounterId}/notes`, {
      noteType: 'note',
      body: 'Synthetic owner note before signing',
      reason,
    })
    expect(ownerNote.statusCode).toBe(200)

    await setSessionTimestamps(db.pools, ownerJar, { mfaVerifiedAt: new Date(Date.now() - 31 * 60 * 1000) })
    const staleMfaSign = await postJson(app, ownerJar, `/api/v1/tenant/encounters/${ownerEncounterId}/sign`, { reason })
    expect(staleMfaSign.statusCode).toBe(403)
    expect(json<Problem>(staleMfaSign).code).toBe('RECENT_MFA_REQUIRED')

    await setSessionTimestamps(db.pools, ownerJar, { mfaVerifiedAt: new Date() })
    const freshMfaSign = await postJson(app, ownerJar, `/api/v1/tenant/encounters/${ownerEncounterId}/sign`, { reason })
    expect(freshMfaSign.statusCode).toBe(200)

    // Verifying a lab result is also a clinical signature and must use the
    // same freshness step-up as encounter and prescription signing.
    const labOrder = await postJson(app, doctorAJar, '/api/v1/tenant/lab-orders', {
      patientId,
      testName: 'Synthetic freshness laboratory test',
    })
    expect(labOrder.statusCode).toBe(201)
    const result = await postJson(app, doctorAJar, '/api/v1/tenant/lab-results', {
      patientId,
      labOrderId: json<{ id: string }>(labOrder).id,
      valueText: '9.0',
      unit: 'mg/dL',
      flagCode: 'normal',
    })
    expect(result.statusCode).toBe(201)
    const resultId = json<{ id: string }>(result).id

    await setSessionTimestamps(db.pools, doctorAJar, { createdAt: new Date(Date.now() - 31 * 60 * 1000) })
    const staleVerify = await postJson(app, doctorAJar, `/api/v1/tenant/lab-results/${resultId}/verify`, { reason })
    expect(staleVerify.statusCode).toBe(403)
    expect(json<Problem>(staleVerify).code).toBe('RECENT_AUTHENTICATION_REQUIRED')

    await setSessionTimestamps(db.pools, doctorAJar, { createdAt: new Date() })
    const freshVerify = await postJson(app, doctorAJar, `/api/v1/tenant/lab-results/${resultId}/verify`, { reason })
    expect(freshVerify.statusCode).toBe(200)
    expect(json<{ status: string }>(freshVerify).status).toBe('verified')
  })

  it('publishes clinical response schemas and a 404 problem response in OpenAPI', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' })
    expect(response.statusCode).toBe(200)
    const spec = json<OpenApiSpec>(response)
    const timeline = spec.paths['/tenant/patients/{id}/timeline']?.get
    const timelineSchema = JSON.stringify(timeline?.responses?.['200']?.content?.['application/json']?.schema ?? {})
    expect(spec.components?.schemas).toHaveProperty('ClinicalTimelineEntry')
    expect(timelineSchema).toContain('"kind"')
    expect(timelineSchema).toContain('"at"')
    expect(timelineSchema).not.toContain('entityId')
    expect(timelineSchema).not.toContain('occurredAt')
    expect(timeline?.responses).toHaveProperty('404')
  })

  it('enforces tenant-scoped references and no-delete rules directly in the database', async () => {
    const crossTenantPatient = db.pools.migration.query(
      `INSERT INTO patients (tenant_id, mrn, full_name, primary_physician_id, status)
       VALUES ($1, 'MRN-HARD-CROSS', 'Synthetic cross-tenant physician', $2, 'active')`,
      [tenantId, otherDoctorId],
    )
    await expect(crossTenantPatient).rejects.toThrow()

    const appointment = await postJson(app, ownerJar, '/api/v1/tenant/appointments', {
      patientId,
      doctorId: doctorAId,
      startAt: localTime(11),
      durationMinutes: 30,
    })
    expect(appointment.statusCode).toBe(201)
    const appointmentId = json<{ id: string }>(appointment).id
    const appointmentDelete = withTenantTransaction(db.pools.tenant, tenantId, (client) =>
      client.query('DELETE FROM appointments WHERE appointment_id = $1', [appointmentId]),
    )
    await expect(appointmentDelete).rejects.toThrow()

    const encounter = await postJson(app, doctorAJar, '/api/v1/tenant/encounters', {
      patientId,
      reason: 'Synthetic immutable encounter',
    })
    expect(encounter.statusCode).toBe(201)
    const encounterId = json<{ id: string }>(encounter).id
    const note = await postJson(app, doctorAJar, `/api/v1/tenant/encounters/${encounterId}/notes`, {
      noteType: 'note',
      body: 'Synthetic note for immutable encounter',
      reason,
    })
    expect(note.statusCode).toBe(200)
    const sign = await postJson(app, doctorAJar, `/api/v1/tenant/encounters/${encounterId}/sign`, { reason })
    expect(sign.statusCode).toBe(200)

    const encounterDelete = db.pools.migration.query('DELETE FROM encounters WHERE encounter_id = $1', [encounterId])
    await expect(encounterDelete).rejects.toThrow(/DELETE is not permitted/i)
    const eventDelete = db.pools.migration.query(
      'DELETE FROM appointment_status_events WHERE appointment_id = $1',
      [appointmentId],
    )
    await expect(eventDelete).rejects.toThrow(/append-only|DELETE is not permitted/i)
  })
})
