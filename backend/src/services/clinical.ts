import type { FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import type { AuthContext } from '../auth/context.js'
import { withTenantTransaction } from '../db/client.js'
import { AppError } from '../lib/errors.js'
import { encryptSecret, hashIp, hmacHex, normalizeIdentifier } from '../lib/crypto.js'
import type {
  AddDiagnosisInput,
  AddNoteInput,
  AddPrescriptionItemInput,
  AllergyListQuery,
  AmendPrescriptionInput,
  AppointmentListQuery,
  AppointmentStatusInput,
  ChangeLabOrderStatusInput,
  ChangePatientStatusInput,
  CheckInInput,
  ContraindicationCheckInput,
  CreateAllergyInput,
  CreateAppointmentInput,
  CreateDocumentInput,
  CreateEncounterInput,
  CreateLabOrderInput,
  CreateLabResultInput,
  CreateObservationInput,
  CreatePatientInput,
  CreatePrescriptionInput,
  DocumentListQuery,
  EncounterListQuery,
  LabOrderListQuery,
  LabResultListQuery,
  MedicationListQuery,
  ObservationListQuery,
  PatientListQuery,
  PrescriptionListQuery,
  SignInput,
  UpdateAppointmentInput,
  UpdateEncounterInput,
  UpdatePatientInput,
  VerifyAllergyInput,
  VerifyLabResultInput,
} from '../schemas/clinical.js'

type Queryable = Pick<PoolClient, 'query'>
type ClinicalActor = { userId: string; tenantId: string; roleName: string; permissions: string[] }
type PatientReadOperation =
  | 'detail'
  | 'timeline'
  | 'record'
  | 'allergies'
  | 'observations'
  | 'documents'

type PatientRow = {
  patientId: string
  mrn: string
  fullName: string
  phoneE164: string | null
  email: string | null
  address: string | null
  dateOfBirth: Date | string | null
  genderCode: string | null
  bloodTypeCode: string | null
  status: string
  primaryPhysicianId: string | null
  registeredAt: Date | string
  createdAt: Date | string
}

type PatientReadContext = {
  client: PoolClient
  current: ClinicalActor
  ownDoctorId: string | null
  patient: PatientRow
}

type TimelineRow = {
  kind: string
  id: string
  occurredAt: Date | string
  label: string
}

type AppointmentTransitionRow = {
  appointmentId: string
  patientId: string
  doctorId: string | null
  status: string
  version: number | string
  queueNumber: string | null
  startAt: Date | string
  branchId: string | null
}

type AppointmentTransitionResult = {
  appointment: AppointmentTransitionRow
  changed: boolean
  fromStatus: string
  status: string
  version: number
  queueNumber: string | null
}

type AppointmentTransitionInput = {
  toStatus: string
  reason: string
  action: string
  ownDoctorId: string | null
  requestId?: string | null
  allowedTargets?: string[]
  idempotent?: boolean
  allocateQueue?: { timezone: string }
}

const SIGNATURE_FRESHNESS_MS = 30 * 60 * 1000

const zeroUuid = '00000000-0000-0000-0000-000000000000'
const appointmentTransitions: Record<string, string[]> = {
  scheduled: ['waiting', 'cancelled', 'no_show'],
  waiting: ['in_examination', 'cancelled', 'no_show'],
  in_examination: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  no_show: [],
}
const labTransitions: Record<string, string[]> = {
  ordered: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
}
const normalizedNameSql = `btrim(regexp_replace(regexp_replace(regexp_replace(lower(full_name), '[أإآ]', 'ا', 'g'), 'ـ', '', 'g'), '\\s+', ' ', 'g'))`

function fail(status: number, code: string, message: string): never {
  throw new AppError({ status, code, message })
}

type DbRow = Record<string, unknown>

async function one<T = DbRow>(db: Queryable, text: string, params: unknown[] = []): Promise<T | null> {
  const result = await db.query(text, params)
  return (result.rows[0] as T | undefined) ?? null
}

async function many<T = DbRow>(db: Queryable, text: string, params: unknown[] = []): Promise<T[]> {
  const result = await db.query(text, params)
  return result.rows as T[]
}

function asText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function asNullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return new Date(value).toISOString()
  return null
}

/** DATE columns come back from pg as local-midnight Dates; toISOString() can shift the calendar day. */
function dateOnly(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  if (typeof value !== 'string') return null
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : iso(value)?.slice(0, 10) ?? null
}

function num(value: unknown): number {
  if (value === null || value === undefined) return 0
  if (typeof value === 'number') return value
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

// Arabic-safe display-name normalization for duplicate review. It folds the
// three common hamza forms and tatweel, then collapses whitespace; it never
// removes other identity-bearing letters.
function normalizeClinicalName(value: string): string {
  return value
    .replace(/[أإآ]/g, 'ا')
    .replace(/ـ/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function assertRecentSigningSession(request: FastifyRequest): void {
  const auth = request.auth
  if (!auth) fail(401, 'AUTHENTICATION_REQUIRED', 'يرجى تسجيل الدخول أولاً.')
  const now = Date.now()
  const anchor = auth.mfaEnabledAt ? auth.session.mfaVerifiedAt : auth.session.createdAt
  const code = auth.mfaEnabledAt ? 'RECENT_MFA_REQUIRED' : 'RECENT_AUTHENTICATION_REQUIRED'
  const message = auth.mfaEnabledAt
    ? 'يلزم التحقق من المصادقة الثنائية خلال الدقائق الثلاثين الماضية قبل التوقيع.'
    : 'يلزم تسجيل دخول حديث خلال الدقائق الثلاثين الماضية قبل التوقيع.'
  if (
    !anchor ||
    now - new Date(anchor).getTime() > SIGNATURE_FRESHNESS_MS ||
    new Date(anchor).getTime() > now + 60_000
  ) {
    fail(403, code, message)
  }
}

function pagination(query: { page: number; pageSize: number }) {
  return { limit: query.pageSize, offset: (query.page - 1) * query.pageSize }
}

function actor(request: FastifyRequest): ClinicalActor {
  const auth = request.auth
  if (!auth?.tenant) fail(403, 'TENANT_FORBIDDEN', 'لا تملك صلاحية الوصول إلى هذه العيادة.')
  return {
    userId: auth.userId,
    tenantId: auth.tenant.membership.tenantId,
    roleName: auth.tenant.membership.roleName,
    permissions: auth.tenant.permissions,
  }
}

function requestMeta(request: FastifyRequest, config: AuthContext['config']) {
  return {
    requestId: (request as { requestId?: string }).requestId ?? null,
    ipHash: hashIp(request.ip, config.SESSION_PEPPER),
  }
}

async function insertAudit(
  client: PoolClient,
  input: {
    tenantId: string
    actorId: string | null
    action: string
    entityType: string
    entityId?: unknown
    patientId?: unknown
    reason: string
    beforeJson?: unknown
    afterJson?: unknown
    requestId?: string | null
    ipHash?: string | null
  },
): Promise<void> {
  // Clinical values are deliberately excluded from audit payloads; only
  // identifiers and workflow state are retained.
  await client.query(
    `INSERT INTO audit_logs (
       tenant_id, user_id, action, entity_type, entity_id, patient_id, before_json, after_json,
       reason, request_id, ip_hash, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, now())`,
    [
      input.tenantId,
      input.actorId,
      input.action,
      input.entityType,
      asNullableText(input.entityId),
      asNullableText(input.patientId),
      input.beforeJson === undefined ? null : JSON.stringify(input.beforeJson),
      input.afterJson === undefined ? null : JSON.stringify(input.afterJson),
      input.reason,
      input.requestId ?? null,
      input.ipHash ?? null,
    ],
  )
}

async function logAccess(
  client: PoolClient,
  input: {
    tenantId: string
    userId: string
    patientIds: unknown[]
    endpoint: string
    purpose: string
    requestId?: string | null
  },
): Promise<void> {
  const ids = [...new Set(input.patientIds.map(asText).filter(Boolean))]
  if (ids.length === 0) return
  await client.query(
    `INSERT INTO access_logs (tenant_id, user_id, patient_id, endpoint, purpose_code, request_id, created_at)
     SELECT $1, $2, patient_id, $3, $4, $5, now() FROM unnest($6::uuid[]) AS patient_id`,
    [input.tenantId, input.userId, input.endpoint, input.purpose, input.requestId ?? null, ids],
  )
}

function validTimezone(value: string | null | undefined): value is string {
  if (!value) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

async function clinicTimezone(context: AuthContext, tenantId: string): Promise<string> {
  const row = await context.pools.platform.query<{ timezone: string }>(
    'SELECT default_timezone AS timezone FROM tenants WHERE tenant_id = $1',
    [tenantId],
  )
  const timezone = row.rows[0]?.timezone
  return validTimezone(timezone) ? timezone : 'UTC'
}

async function resolveDoctorId(client: PoolClient, current: ClinicalActor): Promise<string | null> {
  const row = await one<{ doctorId: string }>(
    client,
    `SELECT doctor_id AS "doctorId" FROM doctors
      WHERE tenant_id = $1 AND user_id = $2 AND status = 'active' AND deleted_at IS NULL LIMIT 1`,
    [current.tenantId, current.userId],
  )
  return row?.doctorId ?? null
}

function assertDoctorOwnership(current: ClinicalActor, objectDoctorId: unknown, ownDoctorId: unknown): void {
  if (current.roleName !== 'doctor') return
  const objectId = asNullableText(objectDoctorId)
  const ownId = asNullableText(ownDoctorId)
  if (!objectId || !ownId || objectId !== ownId) {
    fail(404, 'CLINICAL_RECORD_NOT_FOUND', 'السجل الطبي المطلوب غير موجود.')
  }
}

async function assertPatient(client: PoolClient, tenantId: string, patientId: string, activeOnly = false) {
  const row = await one(
    client,
    `SELECT patient_id AS "patientId", mrn, full_name AS "fullName", status, date_of_birth AS "dateOfBirth"
       FROM patients WHERE tenant_id = $1 AND patient_id = $2`,
    [tenantId, patientId],
  )
  if (!row) fail(404, 'PATIENT_NOT_FOUND', 'المريض غير موجود.')
  if (activeOnly && row.status !== 'active') fail(409, 'PATIENT_INACTIVE', 'سجل المريض غير نشط.')
  return row
}

async function assertReferences(
  client: PoolClient,
  tenantId: string,
  refs: { doctorId?: unknown; branchId?: unknown; departmentId?: unknown },
): Promise<void> {
  const doctorId = asNullableText(refs.doctorId)
  const branchId = asNullableText(refs.branchId)
  const departmentId = asNullableText(refs.departmentId)
  if (doctorId) {
    const row = await one(
      client,
      "SELECT doctor_id FROM doctors WHERE tenant_id = $1 AND doctor_id = $2 AND status = 'active' AND deleted_at IS NULL",
      [tenantId, doctorId],
    )
    if (!row) fail(400, 'INVALID_DOCTOR_REFERENCE', 'الطبيب المحدد غير صالح في هذه العيادة.')
  }
  if (branchId) {
    const row = await one(
      client,
      "SELECT branch_id FROM branches WHERE tenant_id = $1 AND branch_id = $2 AND status = 'active' AND deleted_at IS NULL",
      [tenantId, branchId],
    )
    if (!row) fail(400, 'INVALID_BRANCH_REFERENCE', 'الفرع المحدد غير صالح في هذه العيادة.')
  }
  if (departmentId) {
    const row = await one(
      client,
      "SELECT department_id FROM departments WHERE tenant_id = $1 AND department_id = $2 AND status = 'active' AND deleted_at IS NULL",
      [tenantId, departmentId],
    )
    if (!row) fail(400, 'INVALID_DEPARTMENT_REFERENCE', 'القسم المحدد غير صالح في هذه العيادة.')
  }
}

async function assertPatientEntitlement(context: AuthContext, tenantId: string): Promise<void> {
  const subscription = await context.pools.platform.query<{ expiresAt: Date; limitsJson: unknown }>(
    `SELECT ts.expires_at AS "expiresAt", sp.limits_json AS "limitsJson"
       FROM tenant_subscriptions ts JOIN subscription_plans sp ON sp.plan_id = ts.plan_id
      WHERE ts.tenant_id = $1 AND ts.status IN ('trial', 'active', 'grace')
      ORDER BY ts.created_at DESC LIMIT 1`,
    [tenantId],
  )
  const current = subscription.rows[0]
  if (!current || new Date(current.expiresAt).getTime() <= Date.now()) {
    fail(409, 'SUBSCRIPTION_REQUIRED', 'لا يوجد اشتراك صالح لهذه العيادة.')
  }
  const limits = current.limitsJson as Record<string, unknown> | null
  const limit = limits?.patients
  if (typeof limit !== 'number') return
  const count = await withTenantTransaction(context.pools.tenant, tenantId, (client) =>
    one<{ total: number }>(client, 'SELECT count(*)::int AS total FROM patients', []),
  )
  if (num(count?.total) >= limit) fail(409, 'ENTITLEMENT_LIMIT_REACHED', 'تم بلوغ حد المرضى في باقة العيادة.')
}

async function nextMrn(client: PoolClient, tenantId: string): Promise<string> {
  const row = await one<{ value: string }>(
    client,
    `INSERT INTO mrn_counters (tenant_id, next_value) VALUES ($1, 2)
     ON CONFLICT (tenant_id) DO UPDATE SET next_value = mrn_counters.next_value + 1
     RETURNING next_value - 1 AS value`,
    [tenantId],
  )
  if (!row) fail(500, 'MRN_GENERATION_FAILED', 'تعذر إنشاء رقم الملف الطبي.')
  return `MRN-${String(row.value).padStart(6, '0')}`
}

type ContraindicationDecision = {
  resultCode: 'clear' | 'conflict' | 'unknown'
  detailCode: string
  reason: string
}

function normalizeSubstance(value: unknown): string {
  return asText(value)
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ـ/g, '')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim()
}

/**
 * Narrow, auditable allergy-conflict rule. It never claims general drug safety:
 * catalog-linked medications are compared only with this patient's verified,
 * non-superseded allergy substances and recorded names. Free-text items and
 * unavailable catalog rows are reported as unknown.
 */
async function evaluateContraindication(
  db: Queryable,
  tenantId: string,
  patientId: string,
  medicationId: unknown,
  medicationName: string,
): Promise<ContraindicationDecision> {
  const id = asNullableText(medicationId)
  if (!id) {
    return {
      resultCode: 'unknown',
      detailCode: 'catalog_link_missing',
      reason: 'الدواء غير مرتبط بكتالوج العيادة؛ لم يتم إجراء فحص تعارض موثوق.',
    }
  }
  const medication = await one<{ displayName: string; genericName: string; code: string }>(
    db,
    `SELECT display_name AS "displayName", generic_name AS "genericName", code
       FROM medications WHERE tenant_id = $1 AND medication_id = $2 AND is_active = true`,
    [tenantId, id],
  )
  if (!medication) {
    return {
      resultCode: 'unknown',
      detailCode: 'catalog_medication_unavailable',
      reason: 'الدواء غير موجود في كتالوج العيادة النشط؛ لم يتم إجراء فحص تعارض موثوق.',
    }
  }
  const allergies = await many<{ substance: string }>(
    db,
    `SELECT substance FROM allergies
      WHERE tenant_id = $1 AND patient_id = $2 AND verified_by IS NOT NULL AND verified_at IS NOT NULL
        AND supersedes_id IS NULL`,
    [tenantId, patientId],
  )
  const medicationTerms = [medication.genericName, medication.displayName, medication.code, medicationName]
    .map(normalizeSubstance)
    .filter((term) => term.length >= 3)
  const allergyTerms = allergies.map((row) => normalizeSubstance(row.substance)).filter((term) => term.length >= 3)
  const match = medicationTerms.find((term) => allergyTerms.some((allergy) => allergy.includes(term) || term.includes(allergy)))
  if (match) {
    return {
      resultCode: 'conflict',
      detailCode: 'verified_allergy_name_match',
      reason: `يوجد تعارض مع حساسية موثقة مسجلة للمريض (${match}).`,
    }
  }
  if (allergyTerms.length === 0) {
    return {
      resultCode: 'clear',
      detailCode: 'no_verified_allergies_recorded',
      reason: 'لا توجد حساسيات موثقة مسجلة للمريض؛ الفحص يغطي الحساسيات المسجلة فقط.',
    }
  }
  return {
    resultCode: 'clear',
    detailCode: 'no_match_in_recorded_verified_allergies',
    reason: 'لا يوجد تطابق مع الحساسيات الموثقة المسجلة؛ هذا ليس تأكيداً لسلامة الدواء بشكل عام.',
  }
}

async function insertContraindicationCheck(
  db: Queryable,
  input: {
    tenantId: string
    patientId: string
    prescriptionId: string
    medicationId: string | null
    medicationName: string
    decision: ContraindicationDecision
    actorId: string
    requestId: string | null
  },
): Promise<string> {
  const row = await one<{ checkId: string }>(
    db,
    `INSERT INTO contraindication_checks (
       tenant_id, patient_id, prescription_id, medication_id, medication_name,
       result_code, detail_code, reason, checked_by, request_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING check_id AS "checkId"`,
    [
      input.tenantId,
      input.patientId,
      input.prescriptionId,
      input.medicationId,
      input.medicationName,
      input.decision.resultCode,
      input.decision.detailCode,
      input.decision.reason,
      input.actorId,
      input.requestId,
    ],
  )
  return asText(row?.checkId)
}

function labResultDto(row: DbRow) {
  return {
    id: asText(row.resultId),
    patientId: asText(row.patientId),
    labOrderId: asText(row.labOrderId),
    testName: asNullableText(row.testName),
    testCode: row.testCode ?? null,
    valueText: asText(row.valueText),
    unit: row.unit ?? null,
    referenceRange: row.referenceRange ?? null,
    flagCode: asText(row.flagCode),
    status: asText(row.status),
    isVerified: Boolean(row.verifiedBy && row.verifiedAt),
    recordedBy: row.recordedBy ?? null,
    recordedAt: iso(row.recordedAt),
    verifiedBy: row.verifiedBy ?? null,
    verifiedAt: iso(row.verifiedAt),
    supersedesId: row.supersedesId ?? null,
    supersededById: asNullableText(row.supersededById),
    createdAt: iso(row.createdAt),
  }
}

/** Adds contract fields that cannot be computed inside INSERT/UPDATE RETURNING. */
async function enrichLabResult(db: Queryable, tenantId: string, resultId: string, row: DbRow): Promise<DbRow> {
  const extra = await one<{ testName: string | null; supersededById: string | null }>(
    db,
    `SELECT (SELECT test_name FROM lab_orders
              WHERE tenant_id = $1 AND lab_order_id = $2) AS "testName",
            (SELECT result_id FROM lab_results
              WHERE tenant_id = $1 AND supersedes_id = $3 LIMIT 1) AS "supersededById"`,
    [tenantId, row.labOrderId, resultId],
  )
  return { ...row, testName: extra?.testName ?? null, supersededById: extra?.supersededById ?? null }
}

function patientDto(row: DbRow) {
  return {
    id: asText(row.patientId),
    mrn: asText(row.mrn),
    fullName: asText(row.fullName),
    phoneE164: asNullableText(row.phoneE164),
    email: asNullableText(row.email),
    address: asNullableText(row.address),
    dateOfBirth: dateOnly(row.dateOfBirth),
    genderCode: asNullableText(row.genderCode),
    bloodTypeCode: asNullableText(row.bloodTypeCode),
    status: asText(row.status),
    primaryPhysicianId: asNullableText(row.primaryPhysicianId),
    registeredAt: iso(row.registeredAt),
    createdAt: iso(row.createdAt),
  }
}

function appointmentDto(row: DbRow) {
  return {
    id: asText(row.appointmentId),
    patientId: asText(row.patientId),
    patientName: asNullableText(row.patientName),
    mrn: asNullableText(row.mrn),
    doctorId: asNullableText(row.doctorId),
    doctorName: asNullableText(row.doctorName),
    branchId: asNullableText(row.branchId),
    departmentId: asNullableText(row.departmentId),
    startAt: iso(row.startAt),
    endAt: iso(row.endAt),
    durationMinutes: num(row.durationMinutes),
    status: asText(row.status),
    appointmentType: asText(row.appointmentType),
    reason: asNullableText(row.reason),
    notes: asNullableText(row.notes),
    queueNumber: asNullableText(row.queueNumber),
    version: num(row.version),
    createdAt: iso(row.createdAt),
  }
}

function encounterDto(row: DbRow) {
  return {
    id: asText(row.encounterId),
    patientId: asText(row.patientId),
    appointmentId: asNullableText(row.appointmentId),
    doctorId: asNullableText(row.doctorId),
    branchId: asNullableText(row.branchId),
    departmentId: asNullableText(row.departmentId),
    encounterType: asText(row.encounterType),
    reason: asNullableText(row.reason),
    status: asText(row.status),
    startedAt: iso(row.startedAt),
    endedAt: iso(row.endedAt),
    signedAt: iso(row.signedAt),
    signedBy: asNullableText(row.signedBy),
    createdAt: iso(row.createdAt),
  }
}

function prescriptionDto(row: DbRow) {
  return {
    id: asText(row.prescriptionId),
    patientId: asText(row.patientId),
    encounterId: asText(row.encounterId),
    prescriberId: asNullableText(row.prescriberId),
    status: asText(row.status),
    prescribedAt: iso(row.prescribedAt),
    signedAt: iso(row.signedAt),
    signedBy: asNullableText(row.signedBy),
    notes: asNullableText(row.notes),
    reason: asNullableText(row.reason),
    amendsPrescriptionId: asNullableText(row.amendsPrescriptionId),
  }
}

function labOrderDto(row: DbRow) {
  return {
    id: asText(row.labOrderId),
    patientId: asText(row.patientId),
    encounterId: asNullableText(row.encounterId),
    orderedBy: asNullableText(row.orderedBy),
    testName: asText(row.testName),
    testCode: asNullableText(row.testCode),
    priorityCode: asText(row.priorityCode),
    status: asText(row.status),
    notes: asNullableText(row.notes),
    orderedAt: iso(row.orderedAt),
    completedAt: iso(row.completedAt),
    cancelledAt: iso(row.cancelledAt),
    cancellationReason: asNullableText(row.cancellationReason),
  }
}

function allergyDto(row: DbRow) {
  const verifiedAt = iso(row.verifiedAt)
  return {
    id: asText(row.allergyId),
    patientId: asText(row.patientId),
    substance: asText(row.substance),
    reaction: asNullableText(row.reaction),
    severityCode: asText(row.severityCode),
    criticalFlag: Boolean(row.criticalFlag),
    verifiedBy: asNullableText(row.verifiedBy),
    verifiedAt,
    recordedBy: asNullableText(row.recordedBy),
    recordedAt: iso(row.recordedAt),
    supersedesId: asNullableText(row.supersedesId),
    supersededById: asNullableText(row.supersededById),
    isVerified: Boolean(row.verifiedBy && verifiedAt),
  }
}

function observationDto(row: DbRow) {
  const sourceCode = asText(row.sourceCode) === 'demo' ? 'demo' : 'real'
  return {
    id: asText(row.observationId),
    patientId: asText(row.patientId),
    encounterId: asNullableText(row.encounterId),
    code: asText(row.code),
    value: asText(row.valueText),
    unit: asNullableText(row.unit),
    sourceCode,
    sourceLabel: sourceCode === 'demo' ? 'قيمة عرض تجريبي' : 'قياس حقيقي مسجّل',
    isDemo: sourceCode === 'demo',
    recordedBy: asNullableText(row.recordedBy),
    recordedAt: iso(row.recordedAt),
    supersedesId: asNullableText(row.supersedesId),
    supersededById: asNullableText(row.supersededById),
  }
}

function patientDocumentDto(row: DbRow) {
  return {
    id: asText(row.documentId),
    patientId: asText(row.patientId),
    fileId: asText(row.fileId),
    title: asText(row.title),
    categoryCode: asText(row.categoryCode),
    documentDate: dateOnly(row.documentDate),
    isConfidential: Boolean(row.isConfidential),
    scanStatus: asText(row.scanStatus),
    uploadStatus: asText(row.uploadStatus),
    // No storage provider is configured in Phase 7. Never synthesize a URL.
    downloadUrl: null,
    linkedBy: asNullableText(row.linkedBy),
    createdAt: iso(row.createdAt),
  }
}

const allergySelect = `
  SELECT a.allergy_id AS "allergyId", a.patient_id AS "patientId", a.substance, a.reaction,
         a.severity_code AS "severityCode", a.critical_flag AS "criticalFlag",
         a.verified_by AS "verifiedBy", a.verified_at AS "verifiedAt",
         a.recorded_by AS "recordedBy", a.recorded_at AS "recordedAt", a.supersedes_id AS "supersedesId",
         (SELECT a2.allergy_id FROM allergies a2 WHERE a2.tenant_id = a.tenant_id
            AND a2.supersedes_id = a.allergy_id LIMIT 1) AS "supersededById"
    FROM allergies a`

const observationSelect = `
  SELECT o.observation_id AS "observationId", o.patient_id AS "patientId", o.encounter_id AS "encounterId",
         o.code, o.value_text AS "valueText", o.unit, o.source_code AS "sourceCode",
         o.recorded_by AS "recordedBy", o.recorded_at AS "recordedAt", o.supersedes_id AS "supersedesId",
         (SELECT o2.observation_id FROM observations o2 WHERE o2.tenant_id = o.tenant_id
            AND o2.supersedes_id = o.observation_id LIMIT 1) AS "supersededById"
    FROM observations o`

const documentSelect = `
  SELECT d.document_id AS "documentId", d.patient_id AS "patientId", d.file_id AS "fileId",
         d.title, d.category_code AS "categoryCode", d.document_date AS "documentDate",
         d.is_confidential AS "isConfidential", f.scan_status AS "scanStatus",
         f.upload_status AS "uploadStatus", d.linked_by AS "linkedBy", d.created_at AS "createdAt"
    FROM patient_documents d
    JOIN file_objects f ON f.tenant_id = d.tenant_id AND f.file_id = d.file_id`

const appointmentSelect = `
  SELECT a.appointment_id AS "appointmentId", a.patient_id AS "patientId", p.full_name AS "patientName",
         p.mrn, a.doctor_id AS "doctorId", d.display_name AS "doctorName", a.branch_id AS "branchId",
         a.department_id AS "departmentId", a.start_at AS "startAt", a.end_at AS "endAt",
         a.duration_minutes AS "durationMinutes", a.status, a.appointment_type AS "appointmentType",
         a.reason, a.notes, a.queue_number AS "queueNumber", a.version, a.created_at AS "createdAt",
         a.checked_in_at AS "checkedInAt", a.completed_at AS "completedAt",
         a.cancelled_at AS "cancelledAt", a.cancellation_reason AS "cancellationReason"
    FROM appointments a
    JOIN patients p ON p.tenant_id = a.tenant_id AND p.patient_id = a.patient_id
    LEFT JOIN doctors d ON d.tenant_id = a.tenant_id AND d.doctor_id = a.doctor_id`

const encounterSelect = `
  SELECT e.encounter_id AS "encounterId", e.patient_id AS "patientId", e.appointment_id AS "appointmentId",
         e.doctor_id AS "doctorId", e.branch_id AS "branchId", e.department_id AS "departmentId",
         e.encounter_type AS "encounterType", e.reason, e.status, e.started_at AS "startedAt",
         e.ended_at AS "endedAt", e.signed_at AS "signedAt", e.signed_by AS "signedBy", e.created_at AS "createdAt"
    FROM encounters e`

export function createClinicalService(context: AuthContext) {
  const { pools, config } = context

  // Read helpers may be called from inside an open tenant transaction. Reusing
  // that client is required: a separate transaction cannot see uncommitted rows.
  function inTenant<T>(client: PoolClient | undefined, tenantId: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
    return client ? fn(client) : withTenantTransaction(pools.tenant, tenantId, fn)
  }

  // Doctors keep object-level access: a patient is reachable only when the
  // doctor has an encounter for that patient. Non-doctor clinical roles keep
  // the tenant-wide access defined by their permissions.
  async function assertDoctorPatientAccess(
    client: PoolClient,
    current: ClinicalActor,
    patientId: string,
    ownDoctorId: string | null,
  ): Promise<void> {
    if (current.roleName !== 'doctor') return
    if (!ownDoctorId) fail(404, 'CLINICAL_RECORD_NOT_FOUND', 'السجل الطبي المطلوب غير موجود.')
    const row = await one(
      client,
      `SELECT encounter_id FROM encounters
        WHERE tenant_id = $1 AND patient_id = $2 AND doctor_id = $3 LIMIT 1`,
      [current.tenantId, patientId, ownDoctorId],
    )
    if (!row) fail(404, 'CLINICAL_RECORD_NOT_FOUND', 'السجل الطبي المطلوب غير موجود.')
  }

  const patientReadEndpoints: Record<PatientReadOperation, { endpoint: string; purpose: string }> = {
    detail: { endpoint: '/tenant/patients/:id', purpose: 'patient_detail' },
    timeline: { endpoint: '/tenant/patients/:id/timeline', purpose: 'clinical_timeline' },
    record: { endpoint: '/tenant/patients/:id/record', purpose: 'patient_record' },
    allergies: { endpoint: '/tenant/patients/:id/allergies', purpose: 'allergy_list' },
    observations: { endpoint: '/tenant/patients/:id/observations', purpose: 'observation_list' },
    documents: { endpoint: '/tenant/patients/:id/documents', purpose: 'document_list' },
  }

  // One patient read performs one transaction, one ownership resolution and one
  // access-log write. Nested helpers must never call a public read endpoint.
  async function withPatientRead<T>(
    request: FastifyRequest,
    id: string,
    operation: PatientReadOperation,
    read: (context: PatientReadContext) => Promise<T> | T,
  ): Promise<T> {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const ownDoctorId = await resolveDoctorId(client, current)
      const patient = await one<PatientRow>(
        client,
        `SELECT patient_id AS "patientId", mrn, full_name AS "fullName", phone_e164 AS "phoneE164",
                email, address, date_of_birth AS "dateOfBirth", gender_code AS "genderCode",
                blood_type_code AS "bloodTypeCode", status, primary_physician_id AS "primaryPhysicianId",
                registered_at AS "registeredAt", created_at AS "createdAt"
           FROM patients WHERE tenant_id = $1 AND patient_id = $2`,
        [current.tenantId, id],
      )
      if (!patient) fail(404, 'PATIENT_NOT_FOUND', 'المريض غير موجود.')
      const result = await read({ client, current, ownDoctorId, patient })
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [id],
        endpoint: patientReadEndpoints[operation].endpoint,
        purpose: patientReadEndpoints[operation].purpose,
        requestId: meta.requestId,
      })
      return result
    })
  }

  async function loadPatientTimeline(
    client: PoolClient,
    current: ClinicalActor,
    patientId: string,
    ownDoctorId: string | null,
  ): Promise<Array<{ kind: string; id: string; at: string | null; label: string }>> {
    const types: string[] = []
    if (current.permissions.includes('tenant.encounters.read')) types.push('note', 'diagnosis')
    if (current.permissions.includes('tenant.prescriptions.read')) types.push('prescription')
    if (current.permissions.includes('tenant.labs.read')) types.push('lab_order')
    if (current.permissions.includes('tenant.appointments.read')) types.push('appointment')
    if (current.permissions.includes('tenant.patients.read')) types.push('allergy', 'document')
    if (
      current.permissions.includes('tenant.encounters.read') ||
      current.permissions.includes('tenant.vitals.record')
    ) {
      types.push('observation')
    }
    if (current.roleName === 'doctor' && !ownDoctorId) return []

    const branches = [
      `SELECT 'appointment' AS kind, a.appointment_id AS id, a.created_at AS "occurredAt",
              a.status AS label, a.doctor_id AS "ownerId"
         FROM appointments a WHERE a.tenant_id = $1 AND a.patient_id = $2`,
      `SELECT 'note' AS kind, n.note_id AS id, n.created_at AS "occurredAt",
              n.note_type AS label, e.doctor_id AS "ownerId"
         FROM encounter_notes n
         JOIN encounters e ON e.tenant_id = n.tenant_id AND e.encounter_id = n.encounter_id
        WHERE n.tenant_id = $1 AND n.patient_id = $2`,
      `SELECT 'diagnosis' AS kind, d.diagnosis_id AS id, d.recorded_at AS "occurredAt",
              coalesce(d.code, d.description) AS label, e.doctor_id AS "ownerId"
         FROM diagnoses d
         JOIN encounters e ON e.tenant_id = d.tenant_id AND e.encounter_id = d.encounter_id
        WHERE d.tenant_id = $1 AND d.patient_id = $2`,
      `SELECT 'prescription' AS kind, p.prescription_id AS id, p.prescribed_at AS "occurredAt",
              p.status AS label, p.prescriber_id AS "ownerId"
         FROM prescriptions p WHERE p.tenant_id = $1 AND p.patient_id = $2`,
      `SELECT 'lab_order' AS kind, l.lab_order_id AS id, l.ordered_at AS "occurredAt",
              l.status AS label, l.ordered_by AS "ownerId"
         FROM lab_orders l WHERE l.tenant_id = $1 AND l.patient_id = $2`,
       `SELECT 'allergy' AS kind, a.allergy_id AS id, a.recorded_at AS "occurredAt",
               a.severity_code AS label,
               CASE WHEN EXISTS (
                 SELECT 1 FROM encounters e
                  WHERE e.tenant_id = a.tenant_id AND e.patient_id = a.patient_id
                    AND e.doctor_id = $4::uuid
               ) THEN $4::uuid END AS "ownerId"
          FROM allergies a WHERE a.tenant_id = $1 AND a.patient_id = $2`,
       `SELECT 'observation' AS kind, o.observation_id AS id, o.recorded_at AS "occurredAt",
               o.source_code AS label, e.doctor_id AS "ownerId"
          FROM observations o
          LEFT JOIN encounters e ON e.tenant_id = o.tenant_id AND e.encounter_id = o.encounter_id
         WHERE o.tenant_id = $1 AND o.patient_id = $2`,
       `SELECT 'document' AS kind, d.document_id AS id, d.created_at AS "occurredAt",
               d.category_code AS label,
               CASE WHEN EXISTS (
                 SELECT 1 FROM encounters e
                  WHERE e.tenant_id = d.tenant_id AND e.patient_id = d.patient_id
                    AND e.doctor_id = $4::uuid
               ) THEN $4::uuid END AS "ownerId"
          FROM patient_documents d WHERE d.tenant_id = $1 AND d.patient_id = $2`,
    ]
    const params: unknown[] = [
      current.tenantId,
      patientId,
      types.length ? types : ['none'],
      ownDoctorId ?? '00000000-0000-0000-0000-000000000000',
    ]
    const ownerClause = current.roleName === 'doctor' ? ' AND "ownerId" = $4::uuid' : ''
    params.push(50)
    const rows = await many<TimelineRow>(
      client,
      `SELECT kind, id, "occurredAt", label FROM (
         ${branches.join('\n         UNION ALL\n         ')}
       ) clinical_timeline
        WHERE kind = ANY($3::text[])${ownerClause}
        ORDER BY "occurredAt" DESC LIMIT $${params.length}`,
      params,
    )
    return rows.map((row) => ({ kind: row.kind, id: row.id, at: iso(row.occurredAt), label: row.label }))
  }

  async function loadPatientRecordSections(
    client: PoolClient,
    current: ClinicalActor,
    patientId: string,
    ownDoctorId: string | null,
  ): Promise<Record<string, unknown>> {
    const sections: Record<string, unknown> = {}
    const doctorOnly = current.roleName === 'doctor'
    if (doctorOnly && !ownDoctorId) return sections
    const owner = doctorOnly ? '$3::uuid' : 'NULL::uuid'
    const params: unknown[] = [current.tenantId, patientId]
    if (doctorOnly) params.push(ownDoctorId)

    if (current.permissions.includes('tenant.appointments.read')) {
      const rows = await many(
        client,
        `${appointmentSelect} WHERE a.tenant_id = $1 AND a.patient_id = $2
           AND (${owner} IS NULL OR a.doctor_id = ${owner})
         ORDER BY a.start_at DESC LIMIT 20`,
        params,
      )
      sections.appointments = rows.map(appointmentDto)
    }
    if (current.permissions.includes('tenant.encounters.read')) {
      const rows = await many(
        client,
        `${encounterSelect} WHERE e.tenant_id = $1 AND e.patient_id = $2
           AND (${owner} IS NULL OR e.doctor_id = ${owner})
         ORDER BY e.started_at DESC LIMIT 20`,
        params,
      )
      sections.encounters = rows.map(encounterDto)
      const diagnoses = await many(
        client,
        `SELECT d.diagnosis_id AS "diagnosisId", d.encounter_id AS "encounterId", d.code_system AS "codeSystem",
                d.code, d.description, d.clinical_status AS "clinicalStatus", d.certainty_code AS "certaintyCode",
                d.onset_date AS "onsetDate", d.is_primary AS "isPrimary", d.recorded_at AS "recordedAt",
                (SELECT d2.diagnosis_id FROM diagnoses d2 WHERE d2.tenant_id = d.tenant_id
                   AND d2.supersedes_id = d.diagnosis_id LIMIT 1) AS "supersededById"
           FROM diagnoses d
           JOIN encounters e ON e.tenant_id = d.tenant_id AND e.encounter_id = d.encounter_id
          WHERE d.tenant_id = $1 AND d.patient_id = $2
            AND (${owner} IS NULL OR e.doctor_id = ${owner})
          ORDER BY d.recorded_at DESC LIMIT 20`,
        params,
      )
      sections.diagnoses = diagnoses.map((row) => ({
        id: row.diagnosisId,
        encounterId: row.encounterId,
        codeSystem: row.codeSystem,
        code: row.code ?? null,
        description: row.description,
        clinicalStatus: row.clinicalStatus,
        certaintyCode: row.certaintyCode ?? null,
        onsetDate: dateOnly(row.onsetDate),
        isPrimary: Boolean(row.isPrimary),
        recordedAt: iso(row.recordedAt),
        supersededById: row.supersededById ?? null,
      }))
    }
    if (current.permissions.includes('tenant.prescriptions.read')) {
      const rows = await many(
        client,
        `SELECT p.prescription_id AS "prescriptionId", p.encounter_id AS "encounterId", p.status,
                p.prescribed_at AS "prescribedAt", p.signed_at AS "signedAt", p.signed_by AS "signedBy",
                p.amends_prescription_id AS "amendsPrescriptionId"
           FROM prescriptions p
          WHERE p.tenant_id = $1 AND p.patient_id = $2
            AND (${owner} IS NULL OR p.prescriber_id = ${owner})
          ORDER BY p.prescribed_at DESC LIMIT 20`,
        params,
      )
      sections.prescriptions = rows.map((row) => ({
        id: row.prescriptionId,
        encounterId: row.encounterId,
        status: row.status,
        prescribedAt: iso(row.prescribedAt),
        signedAt: iso(row.signedAt),
        signedBy: row.signedBy ?? null,
        amendsPrescriptionId: row.amendsPrescriptionId ?? null,
      }))
    }
    if (current.permissions.includes('tenant.labs.read')) {
      const rows = await many(
        client,
        `SELECT l.lab_order_id AS "labOrderId", l.encounter_id AS "encounterId", l.test_name AS "testName",
                l.test_code AS "testCode", l.priority_code AS "priorityCode", l.status, l.ordered_at AS "orderedAt"
           FROM lab_orders l
          WHERE l.tenant_id = $1 AND l.patient_id = $2
            AND (${owner} IS NULL OR l.ordered_by = ${owner})
          ORDER BY l.ordered_at DESC LIMIT 20`,
        params,
      )
      sections.labOrders = rows.map((row) => ({
        id: row.labOrderId,
        encounterId: row.encounterId ?? null,
        testName: row.testName,
        testCode: row.testCode ?? null,
        priorityCode: row.priorityCode,
        status: row.status,
        orderedAt: iso(row.orderedAt),
      }))
    }
    if (current.permissions.includes('tenant.patients.read')) {
      const allergies = await many(
        client,
        `${allergySelect} WHERE a.tenant_id = $1 AND a.patient_id = $2
           AND (${owner} IS NULL OR EXISTS (
             SELECT 1 FROM encounters e
              WHERE e.tenant_id = a.tenant_id AND e.patient_id = a.patient_id AND e.doctor_id = ${owner}
           ))
         ORDER BY a.recorded_at DESC LIMIT 20`,
        params,
      )
      sections.allergies = allergies.map((row) => {
        const dto = allergyDto(row)
        return {
          id: dto.id,
          substance: dto.substance,
          severityCode: dto.severityCode,
          criticalFlag: dto.criticalFlag,
          verifiedAt: dto.verifiedAt,
          supersededById: dto.supersededById,
          isVerified: dto.isVerified,
        }
      })

      const documents = await many(
        client,
        `${documentSelect} WHERE d.tenant_id = $1 AND d.patient_id = $2
           AND (${owner} IS NULL OR EXISTS (
             SELECT 1 FROM encounters e
              WHERE e.tenant_id = d.tenant_id AND e.patient_id = d.patient_id AND e.doctor_id = ${owner}
           ))
         ORDER BY d.created_at DESC LIMIT 20`,
        params,
      )
      sections.documents = documents.map((row) => {
        const dto = patientDocumentDto(row)
        return {
          id: dto.id,
          title: dto.title,
          categoryCode: dto.categoryCode,
          documentDate: dto.documentDate,
          scanStatus: dto.scanStatus,
          uploadStatus: dto.uploadStatus,
          downloadUrl: dto.downloadUrl,
        }
      })
    }
    if (
      current.permissions.includes('tenant.encounters.read') ||
      current.permissions.includes('tenant.vitals.record')
    ) {
      const observations = await many(
        client,
        `${observationSelect}
           LEFT JOIN encounters e ON e.tenant_id = o.tenant_id AND e.encounter_id = o.encounter_id
         WHERE o.tenant_id = $1 AND o.patient_id = $2
           AND (${owner} IS NULL OR e.doctor_id = ${owner})
         ORDER BY o.recorded_at DESC LIMIT 20`,
        params,
      )
      sections.observations = observations.map((row) => {
        const dto = observationDto(row)
        return {
          id: dto.id,
          code: dto.code,
          value: dto.value,
          unit: dto.unit,
          sourceCode: dto.sourceCode,
          isDemo: dto.isDemo,
          recordedAt: dto.recordedAt,
          supersededById: dto.supersededById,
        }
      })
    }
    return sections
  }

  async function listPatients(query: PatientListQuery, request: FastifyRequest) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const result = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (query.search) {
        params.push(`%${query.search.replace(/[%_\\]/g, '')}%`)
        clauses.push(`(full_name ILIKE $${params.length} OR mrn ILIKE $${params.length} OR phone_e164 ILIKE $${params.length})`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`status = $${params.length}`)
      }
      const order =
        query.sort === 'name' ? 'lower(full_name) ASC' : query.sort === 'mrn' ? 'mrn ASC' : 'created_at DESC, patient_id DESC'
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const rows = await many(
        client,
        `SELECT patient_id AS "patientId", mrn, full_name AS "fullName", phone_e164 AS "phoneE164",
                email, address, date_of_birth AS "dateOfBirth", gender_code AS "genderCode",
                blood_type_code AS "bloodTypeCode", status, primary_physician_id AS "primaryPhysicianId",
                registered_at AS "registeredAt", created_at AS "createdAt", count(*) OVER () AS total
           FROM patients WHERE ${clauses.join(' AND ')} ORDER BY ${order}
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: rows.map((row) => row.patientId),
        endpoint: request.url.split('?')[0] ?? '/tenant/patients',
        purpose: 'patient_list',
        requestId: meta.requestId,
      })
      return rows
    })
    return {
      items: result.map(patientDto),
      page: query.page,
      pageSize: query.pageSize,
      total: result.length ? num(result[0]!.total) : 0,
    }
  }

  async function getPatient(id: string, request: FastifyRequest) {
    return withPatientRead(request, id, 'detail', ({ patient }) => patientDto(patient))
  }

  async function createPatient(request: FastifyRequest, input: CreatePatientInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    await assertPatientEntitlement(context, current.tenantId)
    const nationalHash = input.nationalId
      ? hmacHex(config.SESSION_PEPPER, `national-id:${normalizeIdentifier(input.nationalId)}`)
      : null
    const encrypted = input.nationalId
      ? Buffer.from(
          encryptSecret(
            normalizeIdentifier(input.nationalId),
            Buffer.from(hmacHex(config.MFA_ENCRYPTION_KEY, 'national-id-encryption'), 'hex').toString('base64'),
          ),
          'utf8',
        )
      : null
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      if (nationalHash) {
        const duplicate = await one(
          client,
          'SELECT patient_id FROM patients WHERE tenant_id = $1 AND national_id_hash = $2 AND deleted_at IS NULL',
          [current.tenantId, nationalHash],
        )
        if (duplicate) fail(409, 'PATIENT_DUPLICATE_NATIONAL_ID', 'يوجد مريض مسجل بهذا الرقم الوطني.')
      }
      const suspected = await one<{ patientId: string; dateOfBirth: Date | string | null }>(
        client,
        `SELECT patient_id AS "patientId", date_of_birth AS "dateOfBirth" FROM patients
          WHERE tenant_id = $1 AND deleted_at IS NULL AND ${normalizedNameSql} = $2
          LIMIT 1`,
        [current.tenantId, normalizeClinicalName(input.fullName)],
      )
      if (suspected) {
        const existingDob = dateOnly(suspected.dateOfBirth)
        if (input.dateOfBirth && existingDob === input.dateOfBirth) {
          fail(409, 'PATIENT_DUPLICATE_CANDIDATE', 'يوجد سجل مطابق للاسم وتاريخ الميلاد؛ راجع السجل الحالي قبل التسجيل.')
        }
        fail(409, 'DUPLICATE_REVIEW_REQUIRED', 'يوجد سجل مشابه يتطلب مراجعة قبل إضافة مريض جديد.')
      }
      const mrn = await nextMrn(client, current.tenantId)
      const row = await one(
        client,
        `INSERT INTO patients (
           tenant_id, mrn, full_name, phone_e164, email, address, date_of_birth, gender_code, blood_type_code,
           national_id_hash, national_id_encrypted, status, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11, 'active', $12, $12)
         RETURNING patient_id AS "patientId", mrn, full_name AS "fullName", phone_e164 AS "phoneE164",
                   email, address, date_of_birth AS "dateOfBirth", gender_code AS "genderCode",
                   blood_type_code AS "bloodTypeCode", status, primary_physician_id AS "primaryPhysicianId",
                   registered_at AS "registeredAt", created_at AS "createdAt"`,
        [
          current.tenantId,
          mrn,
          input.fullName,
          input.phoneE164 ?? null,
          input.email ?? null,
          input.address ?? null,
          input.dateOfBirth ?? null,
          input.genderCode ?? null,
          input.bloodTypeCode ?? null,
          nationalHash,
          encrypted,
          current.userId,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'patient_created',
        entityType: 'patient',
        entityId: row!.patientId,
        patientId: row!.patientId,
        reason: input.reason,
        afterJson: { patientId: row!.patientId, status: 'active' },
        ...meta,
      })
      return patientDto(row!)
    })
  }

  async function updatePatient(request: FastifyRequest, id: string, input: UpdatePatientInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, id)
      if (input.fullName !== undefined || input.dateOfBirth !== undefined) {
        const existing = await one<{ fullName: string; dateOfBirth: Date | string | null }>(
          client,
          'SELECT full_name AS "fullName", date_of_birth AS "dateOfBirth" FROM patients WHERE tenant_id = $1 AND patient_id = $2',
          [current.tenantId, id],
        )
        const candidateName = input.fullName ?? existing?.fullName ?? ''
        const candidateDob =
          input.dateOfBirth !== undefined ? input.dateOfBirth : dateOnly(existing?.dateOfBirth)
        if (candidateName && candidateDob) {
          const suspected = await one<{ patientId: string; dateOfBirth: Date | string | null }>(
            client,
            `SELECT patient_id AS "patientId", date_of_birth AS "dateOfBirth" FROM patients
              WHERE tenant_id = $1 AND deleted_at IS NULL AND patient_id <> $2
                AND ${normalizedNameSql} = $3 LIMIT 1`,
            [current.tenantId, id, normalizeClinicalName(candidateName)],
          )
          if (suspected && dateOnly(suspected.dateOfBirth) === candidateDob) {
            fail(409, 'PATIENT_DUPLICATE_CANDIDATE', 'يوجد سجل آخر بنفس الاسم وتاريخ الميلاد؛ راجع السجلات قبل المتابعة.')
          }
        }
      }
      const nationalHash =
        input.nationalId === undefined
          ? undefined
          : input.nationalId === null
            ? null
            : hmacHex(config.SESSION_PEPPER, `national-id:${normalizeIdentifier(input.nationalId)}`)
      if (nationalHash) {
        const duplicate = await one(
          client,
          'SELECT patient_id FROM patients WHERE tenant_id = $1 AND national_id_hash = $2 AND patient_id <> $3 AND deleted_at IS NULL',
          [current.tenantId, nationalHash, id],
        )
        if (duplicate) fail(409, 'PATIENT_DUPLICATE_NATIONAL_ID', 'يوجد مريض مسجل بهذا الرقم الوطني.')
      }
      const encrypted =
        input.nationalId === undefined || input.nationalId === null
          ? null
          : Buffer.from(
              encryptSecret(
                normalizeIdentifier(input.nationalId),
                Buffer.from(hmacHex(config.MFA_ENCRYPTION_KEY, 'national-id-encryption'), 'hex').toString('base64'),
              ),
              'utf8',
            )
      const row = await one(
        client,
        `UPDATE patients SET
           full_name = COALESCE($3, full_name),
           phone_e164 = CASE WHEN $4::boolean THEN $5::varchar ELSE phone_e164 END,
           email = CASE WHEN $6::boolean THEN $7::varchar ELSE email END,
           address = CASE WHEN $8::boolean THEN $9::text ELSE address END,
           date_of_birth = CASE WHEN $10::boolean THEN $11::date ELSE date_of_birth END,
           gender_code = CASE WHEN $12::boolean THEN $13::varchar ELSE gender_code END,
           blood_type_code = CASE WHEN $14::boolean THEN $15::varchar ELSE blood_type_code END,
           national_id_hash = CASE WHEN $16::boolean THEN $17::varchar ELSE national_id_hash END,
           national_id_encrypted = CASE WHEN $18::boolean THEN $19::bytea ELSE national_id_encrypted END,
           updated_by = $20
         WHERE tenant_id = $1 AND patient_id = $2
         RETURNING patient_id AS "patientId", mrn, full_name AS "fullName", phone_e164 AS "phoneE164",
                   email, address, date_of_birth AS "dateOfBirth", gender_code AS "genderCode",
                   blood_type_code AS "bloodTypeCode", status, primary_physician_id AS "primaryPhysicianId",
                   registered_at AS "registeredAt", created_at AS "createdAt"`,
        [
          current.tenantId,
          id,
          input.fullName ?? null,
          input.phoneE164 !== undefined,
          input.phoneE164 ?? null,
          input.email !== undefined,
          input.email ?? null,
          input.address !== undefined,
          input.address ?? null,
          input.dateOfBirth !== undefined,
          input.dateOfBirth ?? null,
          input.genderCode !== undefined,
          input.genderCode ?? null,
          input.bloodTypeCode !== undefined,
          input.bloodTypeCode ?? null,
          nationalHash !== undefined,
          nationalHash ?? null,
          input.nationalId !== undefined,
          encrypted,
          current.userId,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'patient_updated',
        entityType: 'patient',
        entityId: id,
        patientId: id,
        reason: input.reason,
        beforeJson: { patientId: id },
        afterJson: { patientId: id },
        ...meta,
      })
      return patientDto(row!)
    })
  }

  async function changePatientStatus(request: FastifyRequest, id: string, input: ChangePatientStatusInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await assertPatient(client, current.tenantId, id)
      const row = await one(
        client,
        'UPDATE patients SET status = $3, updated_by = $4 WHERE tenant_id = $1 AND patient_id = $2 RETURNING status',
        [current.tenantId, id, input.status, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'patient_status_changed',
        entityType: 'patient',
        entityId: id,
        patientId: id,
        reason: input.reason,
        beforeJson: { status: before.status },
        afterJson: { status: row!.status },
        ...meta,
      })
      return { id, status: row!.status as string }
    })
  }

  async function getPatientTimeline(request: FastifyRequest, id: string) {
    return withPatientRead(request, id, 'timeline', ({ client, current, ownDoctorId, patient }) =>
      loadPatientTimeline(client, current, patient.patientId, ownDoctorId),
    )
  }

  async function getPatientRecord(request: FastifyRequest, id: string) {
    return withPatientRead(request, id, 'record', async ({ client, current, ownDoctorId, patient }) => ({
      patient: patientDto(patient),
      sections: await loadPatientRecordSections(client, current, patient.patientId, ownDoctorId),
      timeline: await loadPatientTimeline(client, current, patient.patientId, ownDoctorId),
    }))
  }

  async function listAppointments(query: AppointmentListQuery, request: FastifyRequest) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const timezone = await clinicTimezone(context, current.tenantId)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    const result = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['a.tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (current.roleName === 'doctor') {
        if (!own) return { rows: [], counts: [] as DbRow[] }
        params.push(own)
        clauses.push(`a.doctor_id = $${params.length}`)
      }
      params.push(timezone)
      const tz = `$${params.length}`
      if (query.date) {
        params.push(query.date)
        clauses.push(`a.start_at >= ($${params.length}::date AT TIME ZONE ${tz}) AT TIME ZONE 'UTC'`)
        clauses.push(`a.start_at < (($${params.length}::date + 1) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC'`)
      }
      if (query.from) {
        params.push(query.from)
        clauses.push(`a.start_at >= ($${params.length}::date AT TIME ZONE ${tz}) AT TIME ZONE 'UTC'`)
      }
      if (query.to) {
        params.push(query.to)
        clauses.push(`a.start_at < (($${params.length}::date + 1) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC'`)
      }
      if (query.doctorId) {
        params.push(query.doctorId)
        clauses.push(`a.doctor_id = $${params.length}`)
      }
      if (query.branchId) {
        params.push(query.branchId)
        clauses.push(`a.branch_id = $${params.length}`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`a.status = $${params.length}`)
      }
      if (query.search) {
        params.push(`%${query.search.replace(/[%_\\]/g, '')}%`)
        clauses.push(`(p.full_name ILIKE $${params.length} OR p.mrn ILIKE $${params.length})`)
      }
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const rows = await many(
        client,
        `${appointmentSelect} WHERE ${clauses.join(' AND ')} ORDER BY a.start_at DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      const counts = await many(
        client,
        `SELECT a.status AS status, count(*)::int AS total FROM appointments a
          WHERE ${clauses.join(' AND ')} GROUP BY a.status`,
        params.slice(0, params.length - 2),
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: rows.map((row) => row.patientId),
        endpoint: '/tenant/appointments',
        purpose: 'appointment_list',
        requestId: meta.requestId,
      })
      return { rows, counts }
    })
    return {
      items: result.rows.map(appointmentDto),
      counts: Object.fromEntries(result.counts.map((row) => [row.status, num(row.total)])),
      page: query.page,
      pageSize: query.pageSize,
    }
  }

  async function getAppointment(id: string, request: FastifyRequest, tx?: PoolClient) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = tx ? await resolveDoctorId(tx, current) : await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return inTenant(tx, current.tenantId, async (client) => {
      const row = await one(
        client,
        `${appointmentSelect} WHERE a.tenant_id = $1 AND a.appointment_id = $2`,
        [current.tenantId, id],
      )
      if (!row) fail(404, 'APPOINTMENT_NOT_FOUND', 'الموعد غير موجود.')
      assertDoctorOwnership(current, row.doctorId ?? null, own)
      const events = await many(
        client,
        `SELECT event_id AS "eventId", from_status AS "fromStatus", to_status AS "toStatus",
                reason, actor_id AS "actorId", created_at AS "createdAt"
           FROM appointment_status_events WHERE tenant_id = $1 AND appointment_id = $2
          ORDER BY created_at ASC`,
        [current.tenantId, id],
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [row.patientId],
        endpoint: '/tenant/appointments/:id',
        purpose: 'appointment_detail',
        requestId: meta.requestId,
      })
      return {
        ...appointmentDto(row),
        checkedInAt: iso(row.checkedInAt),
        completedAt: iso(row.completedAt),
        cancelledAt: iso(row.cancelledAt),
        cancellationReason: row.cancellationReason ?? null,
        events: events.map((event) => ({
          id: event.eventId,
          fromStatus: event.fromStatus ?? null,
          toStatus: event.toStatus,
          reason: event.reason ?? null,
          at: iso(event.createdAt),
        })),
      }
    })
  }

  async function nextQueueNumber(
    client: PoolClient,
    tenantId: string,
    row: AppointmentTransitionRow,
    timezone: string,
  ): Promise<string> {
    const key = await one<{ key: string }>(
      client,
      `SELECT $1::text || ':' || ($2::timestamptz AT TIME ZONE $3::text)::date::text
              || ':' || coalesce($4::text, '-') || ':' || coalesce($5::text, '-') AS key`,
      [tenantId, row.startAt, timezone, row.doctorId, row.branchId],
    )
    // Serialize daily queue allocation for the same doctor/branch so two
    // concurrent check-ins cannot receive the same number.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key!.key])
    const queue = await one<{ value: number | string }>(
      client,
      `SELECT coalesce(max(queue_number::int), 0) + 1 AS value FROM appointments
        WHERE tenant_id = $1 AND status IN ('waiting', 'in_examination')
          AND (start_at AT TIME ZONE $5)::date = ($4::timestamptz AT TIME ZONE $5)::date
          AND doctor_id IS NOT DISTINCT FROM $2::uuid
          AND branch_id IS NOT DISTINCT FROM $3::uuid`,
      [tenantId, row.doctorId ?? null, row.branchId ?? null, row.startAt, timezone],
    )
    return String(queue!.value)
  }

  async function transitionAppointment(
    client: PoolClient,
    current: ClinicalActor,
    id: string,
    input: AppointmentTransitionInput,
  ): Promise<AppointmentTransitionResult> {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`appointment:${current.tenantId}:${id}`])
    const row = await one<AppointmentTransitionRow>(
      client,
      `SELECT appointment_id AS "appointmentId", patient_id AS "patientId", doctor_id AS "doctorId",
              status, version, queue_number AS "queueNumber", start_at AS "startAt", branch_id AS "branchId"
         FROM appointments WHERE tenant_id = $1 AND appointment_id = $2`,
      [current.tenantId, id],
    )
    if (!row) fail(404, 'APPOINTMENT_NOT_FOUND', 'الموعد غير موجود.')
    assertDoctorOwnership(current, row.doctorId ?? null, input.ownDoctorId)
    const from = row.status as string
    if (from === input.toStatus) {
      if (input.idempotent) {
        return {
          appointment: row,
          changed: false,
          fromStatus: from,
          status: from,
          version: num(row.version),
          queueNumber: row.queueNumber ?? null,
        }
      }
      fail(409, 'APPOINTMENT_TRANSITION_INVALID', 'لا يمكن نقل الموعد إلى حالته الحالية.')
    }
    const allowed = input.allowedTargets ?? appointmentTransitions[from] ?? []
    if (!allowed.includes(input.toStatus)) {
      fail(409, 'APPOINTMENT_TRANSITION_INVALID', 'لا يمكن إجراء هذا التغيير على الموعد في حالته الحالية.')
    }
    const queueNumber = input.allocateQueue
      ? await nextQueueNumber(client, current.tenantId, row, input.allocateQueue.timezone)
      : row.queueNumber
    const updated = await one<{ version: number }>(
      client,
      `UPDATE appointments SET
         status = $3::text,
         checked_in_at = CASE WHEN $3::text = 'waiting' THEN coalesce(checked_in_at, now()) ELSE checked_in_at END,
         started_at = CASE WHEN $3::text = 'in_examination' THEN coalesce(started_at, now()) ELSE started_at END,
         completed_at = CASE WHEN $3::text = 'completed' THEN now() ELSE completed_at END,
         cancelled_at = CASE WHEN $3::text IN ('cancelled', 'no_show') THEN now() ELSE cancelled_at END,
         cancellation_reason = CASE WHEN $3::text IN ('cancelled', 'no_show') THEN $4 ELSE cancellation_reason END,
         queue_number = CASE WHEN $5::boolean THEN $6 ELSE queue_number END,
         version = version + 1, updated_by = $7
       WHERE tenant_id = $1 AND appointment_id = $2 AND version = $8
       RETURNING version::int AS "version"`,
      [
        current.tenantId,
        id,
        input.toStatus,
        input.reason,
        Boolean(input.allocateQueue),
        queueNumber,
        current.userId,
        num(row.version),
      ],
    )
    if (!updated) fail(409, 'APPOINTMENT_VERSION_CONFLICT', 'تم تعديل الموعد من مستخدم آخر.')
    await client.query(
      `INSERT INTO appointment_status_events (tenant_id, appointment_id, from_status, to_status, actor_id, reason, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [current.tenantId, id, from, input.toStatus, current.userId, input.reason, input.requestId ?? null],
    )
    return {
      appointment: row,
      changed: true,
      fromStatus: from,
      status: input.toStatus,
      version: updated.version,
      queueNumber: queueNumber ?? null,
    }
  }

  async function assertNoConflict(
    client: PoolClient,
    tenantId: string,
    doctorId: string | null,
    startLocal: string,
    endLocal: string | null,
    duration: number | null,
    timezone: string,
    excludeId: string | null,
  ): Promise<void> {
    if (!doctorId) return
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`appointment:${tenantId}:${doctorId}`])
    const conflicting = await one(
      client,
      `WITH slot AS (
         SELECT ($3::timestamp AT TIME ZONE $6::text) AS start_at,
                CASE WHEN $4::text IS NOT NULL THEN ($4::timestamp AT TIME ZONE $6::text)
                     ELSE (($3::timestamp AT TIME ZONE $6::text) + ($5::int || ' minutes')::interval) END AS end_at
       )
       SELECT a.appointment_id FROM appointments a, slot
        WHERE a.tenant_id = $1 AND a.doctor_id = $2
          AND a.status NOT IN ('cancelled', 'no_show')
          AND a.appointment_id <> $7::uuid
          AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(slot.start_at, slot.end_at, '[)')
        LIMIT 1`,
      [tenantId, doctorId, startLocal, endLocal, duration ?? 30, timezone, excludeId ?? zeroUuid],
    )
    if (conflicting) fail(409, 'APPOINTMENT_CONFLICT', 'يوجد موعد متعارض مع هذا الوقت للطبيب المحدد.')
  }

  async function createAppointment(request: FastifyRequest, input: CreateAppointmentInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const timezone = await clinicTimezone(context, current.tenantId)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, input.patientId, true)
      await assertReferences(client, current.tenantId, input)
      const own = await resolveDoctorId(client, current)
      if (current.roleName === 'doctor' && input.doctorId && input.doctorId !== own) {
        fail(404, 'APPOINTMENT_NOT_FOUND', 'الموعد غير موجود.')
      }
      const doctorId = input.doctorId ?? (current.roleName === 'doctor' ? own : null)
      await assertNoConflict(
        client,
        current.tenantId,
        doctorId,
        input.startAt,
        input.endAt ?? null,
        input.durationMinutes ?? null,
        timezone,
        null,
      )
      const row = await one(
        client,
        `WITH slot AS (
           SELECT ($6::timestamp AT TIME ZONE $13::text) AS start_at,
                  CASE WHEN $7::text IS NOT NULL THEN ($7::timestamp AT TIME ZONE $13::text)
                       ELSE (($6::timestamp AT TIME ZONE $13::text) + ($8::int || ' minutes')::interval) END AS end_at
         )
         INSERT INTO appointments (
           tenant_id, patient_id, doctor_id, branch_id, department_id, start_at, end_at, duration_minutes,
           status, appointment_type, reason, notes, booked_by, created_by, updated_by
         )
         SELECT $1, $2, $3::uuid, $4::uuid, $5::uuid, slot.start_at, slot.end_at,
                EXTRACT(EPOCH FROM (slot.end_at - slot.start_at))::int / 60,
                'scheduled', $9, $10, $11, $12, $12, $12
           FROM slot
         RETURNING appointment_id AS "appointmentId"`,
        [
          current.tenantId,
          input.patientId,
          doctorId,
          input.branchId ?? null,
          input.departmentId ?? null,
          input.startAt,
          input.endAt ?? null,
          input.durationMinutes ?? 30,
          input.appointmentType,
          input.reason ?? null,
          input.notes ?? null,
          current.userId,
          timezone,
        ],
      )
      await client.query(
        `INSERT INTO appointment_status_events (tenant_id, appointment_id, from_status, to_status, actor_id, reason, request_id)
         VALUES ($1, $2, NULL, 'scheduled', $3, $4, $5)`,
        [current.tenantId, row!.appointmentId, current.userId, 'appointment_created', meta.requestId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'appointment_created',
        entityType: 'appointment',
        entityId: row!.appointmentId,
        patientId: input.patientId,
        reason: 'appointment_created',
        afterJson: { appointmentId: row!.appointmentId, status: 'scheduled' },
        ...meta,
      })
      return getAppointment(asText(row!.appointmentId), request, client)
    })
  }

  async function updateAppointment(request: FastifyRequest, id: string, input: UpdateAppointmentInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const timezone = await clinicTimezone(context, current.tenantId)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await one(
        client,
        `SELECT appointment_id AS "appointmentId", patient_id AS "patientId", doctor_id AS "doctorId",
                status, version, start_at AS "startAt", end_at AS "endAt"
           FROM appointments WHERE tenant_id = $1 AND appointment_id = $2`,
        [current.tenantId, id],
      )
      if (!before) fail(404, 'APPOINTMENT_NOT_FOUND', 'الموعد غير موجود.')
      assertDoctorOwnership(current, before.doctorId ?? null, own)
      if (!['scheduled', 'waiting'].includes(asText(before.status))) {
        fail(409, 'APPOINTMENT_TRANSITION_INVALID', 'لا يمكن تعديل الموعد في حالته الحالية.')
      }
      if (num(before.version) !== input.version) fail(409, 'APPOINTMENT_VERSION_CONFLICT', 'تم تعديل الموعد من مستخدم آخر.')
      if (input.startAt && !input.endAt && !input.durationMinutes) {
        fail(400, 'VALIDATION_ERROR', 'حدد وقت النهاية أو مدة الموعد عند إعادة الجدولة.')
      }
      const timingProvided = Boolean(input.startAt || input.endAt || input.durationMinutes)
      const startLocal = input.startAt ?? ''
      const endLocal = input.endAt ?? null
      const duration = input.durationMinutes ?? null
      const nextDoctorId = input.doctorId === undefined ? before.doctorId : input.doctorId
      if (timingProvided) {
        await assertNoConflict(
          client,
          current.tenantId,
          asNullableText(nextDoctorId),
          startLocal,
          endLocal,
          duration ?? 30,
          timezone,
          id,
        )
      } else if (input.doctorId !== undefined && input.doctorId) {
        const existingLocalStart = await one<{ local: string }>(
          client,
          'SELECT to_char($1::timestamptz AT TIME ZONE $2, \'YYYY-MM-DD"T"HH24:MI\') AS local',
          [before.startAt, timezone],
        )
        await assertNoConflict(
          client,
          current.tenantId,
          asNullableText(nextDoctorId),
          existingLocalStart!.local,
          null,
          30,
          timezone,
          id,
        )
      }
      await assertReferences(client, current.tenantId, {
        doctorId: input.doctorId ?? undefined,
        branchId: input.branchId ?? undefined,
        departmentId: input.departmentId ?? undefined,
      })
      await client.query(
        `WITH slot AS (
           SELECT ($5::timestamp AT TIME ZONE $14::text) AS start_at,
                  CASE WHEN $6::text IS NOT NULL THEN ($6::timestamp AT TIME ZONE $14::text)
                       ELSE (($5::timestamp AT TIME ZONE $14::text) + ($7::int || ' minutes')::interval) END AS end_at
         )
         UPDATE appointments SET
           doctor_id = CASE WHEN $8::boolean THEN $9::uuid ELSE doctor_id END,
           branch_id = CASE WHEN $10::boolean THEN $11::uuid ELSE branch_id END,
           department_id = CASE WHEN $12::boolean THEN $13::uuid ELSE department_id END,
           start_at = CASE WHEN $3::boolean THEN slot.start_at ELSE appointments.start_at END,
           end_at = CASE WHEN $3::boolean THEN slot.end_at ELSE appointments.end_at END,
           duration_minutes = CASE WHEN $3::boolean
             THEN EXTRACT(EPOCH FROM (slot.end_at - slot.start_at))::int / 60 ELSE appointments.duration_minutes END,
           appointment_type = COALESCE($15, appointment_type),
           reason = CASE WHEN $16::boolean THEN $17::text ELSE reason END,
           notes = CASE WHEN $18::boolean THEN $19::text ELSE notes END,
           version = version + 1, updated_by = $20
          FROM slot
         WHERE tenant_id = $1 AND appointment_id = $2 AND version = $4`,
        [
          current.tenantId,
          id,
          timingProvided,
          input.version,
          startLocal || '2000-01-01T00:00',
          endLocal,
          duration ?? 30,
          input.doctorId !== undefined,
          input.doctorId ?? null,
          input.branchId !== undefined,
          input.branchId ?? null,
          input.departmentId !== undefined,
          input.departmentId ?? null,
          timezone,
          input.appointmentType ?? null,
          input.reason !== undefined,
          input.reason ?? null,
          input.notes !== undefined,
          input.notes ?? null,
          current.userId,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'appointment_updated',
        entityType: 'appointment',
        entityId: id,
        patientId: before.patientId,
        reason: input.changeReason,
        beforeJson: { version: num(before.version), status: before.status },
        afterJson: { version: num(before.version) + 1, status: before.status },
        ...meta,
      })
      return getAppointment(id, request, client)
    })
  }

  async function changeAppointmentStatus(request: FastifyRequest, id: string, input: AppointmentStatusInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const transition = await transitionAppointment(client, current, id, {
        toStatus: input.status,
        reason: input.reason ?? 'appointment_status_changed',
        action: 'appointment_status_changed',
        ownDoctorId: own,
        requestId: meta.requestId,
      })
      if (transition.changed) {
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'appointment_status_changed',
          entityType: 'appointment',
          entityId: id,
          patientId: transition.appointment.patientId,
          reason: input.reason ?? 'appointment_status_changed',
          beforeJson: { status: transition.fromStatus, version: num(transition.appointment.version) },
          afterJson: { status: transition.status, version: transition.version },
          ...meta,
        })
      }
      return getAppointment(id, request, client)
    })
  }

  async function checkInAppointment(request: FastifyRequest, id: string, input: CheckInInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const timezone = await clinicTimezone(context, current.tenantId)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const transition = await transitionAppointment(client, current, id, {
        toStatus: 'waiting',
        reason: input.reason ?? 'appointment_checked_in',
        action: 'appointment_checked_in',
        ownDoctorId: own,
        requestId: meta.requestId,
        idempotent: true,
        allocateQueue: { timezone },
      })
      if (transition.changed) {
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'appointment_checked_in',
          entityType: 'appointment',
          entityId: id,
          patientId: transition.appointment.patientId,
          reason: input.reason ?? 'appointment_checked_in',
          beforeJson: { status: transition.fromStatus, version: num(transition.appointment.version) },
          afterJson: { status: 'waiting', version: transition.version, queueNumber: transition.queueNumber },
          ...meta,
        })
      }
      return getAppointment(id, request, client)
    })
  }

  async function listAppointmentEvents(request: FastifyRequest, id: string) {
    const current = actor(request)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const row = await one(
        client,
        'SELECT doctor_id AS "doctorId" FROM appointments WHERE tenant_id = $1 AND appointment_id = $2',
        [current.tenantId, id],
      )
      if (!row) fail(404, 'APPOINTMENT_NOT_FOUND', 'الموعد غير موجود.')
      assertDoctorOwnership(current, row.doctorId ?? null, own)
      const events = await many(
        client,
        `SELECT event_id AS "eventId", from_status AS "fromStatus", to_status AS "toStatus",
                reason, actor_id AS "actorId", created_at AS "createdAt"
           FROM appointment_status_events WHERE tenant_id = $1 AND appointment_id = $2 ORDER BY created_at`,
        [current.tenantId, id],
      )
      return events.map((event) => ({
        id: event.eventId,
        fromStatus: event.fromStatus ?? null,
        toStatus: event.toStatus,
        reason: event.reason ?? null,
        at: iso(event.createdAt),
      }))
    })
  }

  async function listEncounters(query: EncounterListQuery, request: FastifyRequest) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    const rows = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['e.tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (current.roleName === 'doctor') {
        if (!own) return []
        params.push(own)
        clauses.push(`e.doctor_id = $${params.length}`)
      }
      if (query.patientId) {
        params.push(query.patientId)
        clauses.push(`e.patient_id = $${params.length}`)
      }
      if (query.doctorId) {
        params.push(query.doctorId)
        clauses.push(`e.doctor_id = $${params.length}`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`e.status = $${params.length}`)
      }
      if (query.from) {
        params.push(query.from)
        clauses.push(`e.started_at >= $${params.length}::date`)
      }
      if (query.to) {
        params.push(query.to)
        clauses.push(`e.started_at < ($${params.length}::date + 1)`)
      }
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const found = await many(
        client,
        `${encounterSelect} WHERE ${clauses.join(' AND ')} ORDER BY e.started_at DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: found.map((row) => row.patientId),
        endpoint: '/tenant/encounters',
        purpose: 'encounter_list',
        requestId: meta.requestId,
      })
      return found
    })
    return { items: rows.map(encounterDto), page: query.page, pageSize: query.pageSize }
  }

  async function getEncounter(id: string, request: FastifyRequest, tx?: PoolClient) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = tx ? await resolveDoctorId(tx, current) : await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return inTenant(tx, current.tenantId, async (client) => {
      const row = await one(client, `${encounterSelect} WHERE e.tenant_id = $1 AND e.encounter_id = $2`, [
        current.tenantId,
        id,
      ])
      if (!row) fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة الطبية غير موجودة.')
      assertDoctorOwnership(current, row.doctorId ?? null, own)
      const notes = await many(
        client,
        `SELECT note_id AS "noteId", note_type AS "noteType", body, authored_at AS "authoredAt",
                signed_at AS "signedAt", supersedes_id AS "supersedesId",
                (SELECT n2.note_id FROM encounter_notes n2 WHERE n2.tenant_id = n.tenant_id
                   AND n2.supersedes_id = n.note_id LIMIT 1) AS "supersededById"
           FROM encounter_notes n WHERE n.tenant_id = $1 AND n.encounter_id = $2 ORDER BY n.created_at`,
        [current.tenantId, id],
      )
      const diagnoses = await many(
        client,
        `SELECT diagnosis_id AS "diagnosisId", code_system AS "codeSystem", code, description,
                clinical_status AS "clinicalStatus", certainty_code AS "certaintyCode", onset_date AS "onsetDate",
                is_primary AS "isPrimary", recorded_at AS "recordedAt", supersedes_id AS "supersedesId",
                (SELECT d2.diagnosis_id FROM diagnoses d2 WHERE d2.tenant_id = d.tenant_id
                   AND d2.supersedes_id = d.diagnosis_id LIMIT 1) AS "supersededById"
           FROM diagnoses d WHERE d.tenant_id = $1 AND d.encounter_id = $2 ORDER BY d.created_at`,
        [current.tenantId, id],
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [row.patientId],
        endpoint: '/tenant/encounters/:id',
        purpose: 'encounter_detail',
        requestId: meta.requestId,
      })
      return {
        ...encounterDto(row),
        notes: notes.map((note) => ({
          id: note.noteId,
          noteType: note.noteType,
          body: note.body,
          authoredAt: iso(note.authoredAt),
          signedAt: iso(note.signedAt),
          supersedesId: note.supersedesId ?? null,
          supersededById: note.supersededById ?? null,
        })),
        diagnoses: diagnoses.map((item) => ({
          id: item.diagnosisId,
          codeSystem: item.codeSystem,
          code: item.code ?? null,
          description: item.description,
          clinicalStatus: item.clinicalStatus,
          certaintyCode: item.certaintyCode ?? null,
          onsetDate: dateOnly(item.onsetDate),
          isPrimary: Boolean(item.isPrimary),
          recordedAt: iso(item.recordedAt),
          supersedesId: item.supersedesId ?? null,
          supersededById: item.supersededById ?? null,
        })),
      }
    })
  }

  async function createEncounter(request: FastifyRequest, input: CreateEncounterInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, input.patientId, true)
      await assertReferences(client, current.tenantId, input)
      const own = await resolveDoctorId(client, current)
      let doctorId = input.doctorId ?? own
      let branchId = input.branchId ?? null
      let departmentId = input.departmentId ?? null
      if (input.appointmentId) {
        const appointment = await one(
          client,
          `SELECT patient_id AS "patientId", doctor_id AS "doctorId", branch_id AS "branchId",
                  department_id AS "departmentId", status
             FROM appointments WHERE tenant_id = $1 AND appointment_id = $2`,
          [current.tenantId, input.appointmentId],
        )
        if (!appointment || asText(appointment.patientId) !== input.patientId) {
          fail(404, 'APPOINTMENT_NOT_FOUND', 'الموعد المحدد غير موجود لهذا المريض.')
        }
        if (['completed', 'cancelled', 'no_show', 'in_examination'].includes(asText(appointment.status))) {
          const existing = await one(
            client,
            'SELECT encounter_id FROM encounters WHERE tenant_id = $1 AND appointment_id = $2',
            [current.tenantId, input.appointmentId],
          )
          if (existing) fail(409, 'ENCOUNTER_ALREADY_EXISTS', 'تم إنشاء زيارة لهذا الموعد بالفعل.')
          if (asText(appointment.status) !== 'in_examination') {
            fail(409, 'APPOINTMENT_CLOSED', 'لا يمكن بدء زيارة من موعد مغلق.')
          }
        }
        doctorId = asNullableText(appointment.doctorId) ?? doctorId
        branchId = branchId ?? asNullableText(appointment.branchId)
        departmentId = departmentId ?? asNullableText(appointment.departmentId)
      }
      if (input.doctorId && current.roleName === 'doctor' && input.doctorId !== own) {
        fail(404, 'DOCTOR_NOT_FOUND', 'الطبيب المحدد غير موجود.')
      }
      assertDoctorOwnership(current, doctorId ?? null, own)
      if (input.appointmentId) {
        const duplicate = await one(
          client,
          'SELECT encounter_id FROM encounters WHERE tenant_id = $1 AND appointment_id = $2',
          [current.tenantId, input.appointmentId],
        )
        if (duplicate) fail(409, 'ENCOUNTER_ALREADY_EXISTS', 'تم إنشاء زيارة لهذا الموعد بالفعل.')
        await transitionAppointment(client, current, input.appointmentId, {
          toStatus: 'in_examination',
          reason: input.reason ?? 'encounter_created',
          action: 'encounter_created',
          // Starting an encounter is the only legitimate path to
          // in_examination. The public status endpoint cannot use this target
          // override, so scheduled appointments still require check-in there.
          allowedTargets: ['in_examination'],
          ownDoctorId: own,
          requestId: meta.requestId,
          idempotent: true,
        })
      }
      const row = await one(
        client,
        `INSERT INTO encounters (
           tenant_id, patient_id, appointment_id, branch_id, department_id, doctor_id,
           encounter_type, reason, status, created_by, updated_by
         ) VALUES ($1, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7, $8, 'draft', $9, $9)
         RETURNING encounter_id AS "encounterId"`,
        [
          current.tenantId,
          input.patientId,
          input.appointmentId ?? null,
          branchId,
          departmentId,
          doctorId,
          input.encounterType,
          input.reason ?? null,
          current.userId,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'encounter_created',
        entityType: 'encounter',
        entityId: row!.encounterId,
        patientId: input.patientId,
        reason: 'encounter_created',
        afterJson: { encounterId: row!.encounterId, status: 'draft' },
        ...meta,
      })
      return getEncounter(asText(row!.encounterId), request, client)
    })
  }

  async function updateEncounterDraft(request: FastifyRequest, id: string, input: UpdateEncounterInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await one(
        client,
        `SELECT patient_id AS "patientId", doctor_id AS "doctorId", status, reason
           FROM encounters WHERE tenant_id = $1 AND encounter_id = $2`,
        [current.tenantId, id],
      )
      if (!before) fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة الطبية غير موجودة.')
      assertDoctorOwnership(current, before.doctorId ?? null, own)
      if (before.status === 'signed') fail(409, 'ENCOUNTER_IMMUTABLE', 'الزيارة الموقعة غير قابلة للتعديل المباشر.')
      await assertReferences(client, current.tenantId, input)
      await client.query(
        `UPDATE encounters SET
           encounter_type = COALESCE($3, encounter_type),
           reason = CASE WHEN $4::boolean THEN $5::text ELSE reason END,
           branch_id = CASE WHEN $6::boolean THEN $7::uuid ELSE branch_id END,
           department_id = CASE WHEN $8::boolean THEN $9::uuid ELSE department_id END,
           doctor_id = CASE WHEN $10::boolean THEN $11::uuid ELSE doctor_id END,
           status = CASE WHEN status = 'draft' THEN 'in_progress' ELSE status END,
           updated_by = $12
         WHERE tenant_id = $1 AND encounter_id = $2`,
        [
          current.tenantId,
          id,
          input.encounterType ?? null,
          input.reason !== undefined,
          input.reason ?? null,
          input.branchId !== undefined,
          input.branchId ?? null,
          input.departmentId !== undefined,
          input.departmentId ?? null,
          input.doctorId !== undefined,
          input.doctorId ?? null,
          current.userId,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'encounter_updated',
        entityType: 'encounter',
        entityId: id,
        patientId: before.patientId,
        reason: input.changeReason,
        beforeJson: { status: before.status },
        afterJson: { status: 'in_progress' },
        ...meta,
      })
      return getEncounter(id, request, client)
    })
  }

  async function signEncounter(request: FastifyRequest, id: string, input: SignInput) {
    assertRecentSigningSession(request)
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await one(
        client,
        'SELECT patient_id AS "patientId", doctor_id AS "doctorId", status FROM encounters WHERE tenant_id = $1 AND encounter_id = $2',
        [current.tenantId, id],
      )
      if (!before) fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة الطبية غير موجودة.')
      assertDoctorOwnership(current, before.doctorId ?? null, own)
      if (before.status === 'signed') fail(409, 'ENCOUNTER_IMMUTABLE', 'الزيارة موقعة بالفعل.')
      const notes = await one<{ total: string }>(
        client,
        'SELECT count(*)::text AS total FROM encounter_notes WHERE tenant_id = $1 AND encounter_id = $2',
        [current.tenantId, id],
      )
      if (!num(notes?.total)) fail(409, 'ENCOUNTER_INCOMPLETE', 'أضف ملاحظة سريرية واحدة على الأقل قبل التوقيع.')
      await client.query(
        `UPDATE encounters SET status = 'signed', signed_by = $3, signed_at = now(), ended_at = now(), updated_by = $3
          WHERE tenant_id = $1 AND encounter_id = $2 AND status <> 'signed'`,
        [current.tenantId, id, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'encounter_signed',
        entityType: 'encounter',
        entityId: id,
        patientId: before.patientId,
        reason: input.reason,
        beforeJson: { status: before.status },
        afterJson: { status: 'signed', signedBy: current.userId },
        ...meta,
      })
      return getEncounter(id, request, client)
    })
  }

  async function addNote(request: FastifyRequest, id: string, input: AddNoteInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const encounter = await one(
        client,
        'SELECT patient_id AS "patientId", doctor_id AS "doctorId", status FROM encounters WHERE tenant_id = $1 AND encounter_id = $2',
        [current.tenantId, id],
      )
      if (!encounter) fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة الطبية غير موجودة.')
      assertDoctorOwnership(current, encounter.doctorId ?? null, own)
      let supersedesId = input.supersedesId ?? null
      if (supersedesId) {
        const previous = await one(
          client,
          'SELECT note_id FROM encounter_notes WHERE tenant_id = $1 AND encounter_id = $2 AND note_id = $3',
          [current.tenantId, id, supersedesId],
        )
        if (!previous) fail(400, 'INVALID_SUPERSEDES', 'الملاحظة الأصلية غير موجودة في هذه الزيارة.')
        const amended = await one(
          client,
          'SELECT note_id FROM encounter_notes WHERE tenant_id = $1 AND supersedes_id = $2',
          [current.tenantId, supersedesId],
        )
        if (amended) fail(409, 'NOTE_ALREADY_SUPERSEDED', 'تم تصحيح هذه الملاحظة بالفعل.')
      } else if (encounter.status === 'signed') {
        fail(409, 'CORRECTION_REQUIRED', 'بعد التوقيع يجب ربط أي ملاحظة جديدة بملاحظة سابقة عبر supersedesId.')
      }
      if (encounter.status === 'signed' && input.noteType !== 'correction') {
        fail(409, 'CORRECTION_REQUIRED', 'بعد التوقيع تُضاف ملاحظات التصحيح فقط.')
      }
      const row = await one(
        client,
        `INSERT INTO encounter_notes (tenant_id, encounter_id, patient_id, note_type, body, authored_by, signed_at, supersedes_id)
         VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::text = 'signed' THEN now() ELSE NULL END, $8::uuid)
         RETURNING note_id AS "noteId"`,
        [current.tenantId, id, encounter.patientId, input.noteType, input.body, current.userId, encounter.status, supersedesId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: encounter.status === 'signed' ? 'note_corrected' : 'note_added',
        entityType: 'encounter_note',
        entityId: row!.noteId,
        patientId: encounter.patientId,
        reason: input.reason,
        afterJson: { noteId: row!.noteId, supersedesId, encounterId: id },
        ...meta,
      })
      return getEncounter(id, request, client)
    })
  }

  async function addDiagnosis(request: FastifyRequest, id: string, input: AddDiagnosisInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const encounter = await one(
        client,
        'SELECT patient_id AS "patientId", doctor_id AS "doctorId", status FROM encounters WHERE tenant_id = $1 AND encounter_id = $2',
        [current.tenantId, id],
      )
      if (!encounter) fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة الطبية غير موجودة.')
      assertDoctorOwnership(current, encounter.doctorId ?? null, own)
      let supersedesId = input.supersedesId ?? null
      if (supersedesId) {
        const previous = await one(
          client,
          'SELECT diagnosis_id FROM diagnoses WHERE tenant_id = $1 AND encounter_id = $2 AND diagnosis_id = $3',
          [current.tenantId, id, supersedesId],
        )
        if (!previous) fail(400, 'INVALID_SUPERSEDES', 'التشخيص الأصلي غير موجود في هذه الزيارة.')
        const amended = await one(
          client,
          'SELECT diagnosis_id FROM diagnoses WHERE tenant_id = $1 AND supersedes_id = $2',
          [current.tenantId, supersedesId],
        )
        if (amended) fail(409, 'DIAGNOSIS_ALREADY_SUPERSEDED', 'تم تصحيح هذا التشخيص بالفعل.')
      } else if (encounter.status === 'signed') {
        fail(409, 'CORRECTION_REQUIRED', 'بعد التوقيع يجب ربط أي تشخيص جديد بتشخيص سابق عبر supersedesId.')
      }
      if (input.isPrimary) {
        const primary = await one(
          client,
          `SELECT diagnosis_id FROM diagnoses d
            WHERE d.tenant_id = $1 AND d.encounter_id = $2 AND d.is_primary
              AND NOT EXISTS (SELECT 1 FROM diagnoses d2 WHERE d2.tenant_id = d.tenant_id AND d2.supersedes_id = d.diagnosis_id)
              AND d.diagnosis_id <> $3::uuid`,
          [current.tenantId, id, supersedesId ?? zeroUuid],
        )
        if (primary) fail(409, 'PRIMARY_DIAGNOSIS_EXISTS', 'يوجد تشخيص رئيسي حالي لهذه الزيارة.')
      }
      const row = await one(
        client,
        `INSERT INTO diagnoses (
           tenant_id, patient_id, encounter_id, code_system, code, description, clinical_status,
           certainty_code, onset_date, is_primary, recorded_by, supersedes_id
         ) VALUES ($1, $2, $3, 'ICD-10', $4, $5, $6, $7, $8::date, $9, $10, $11::uuid)
         RETURNING diagnosis_id AS "diagnosisId"`,
        [
          current.tenantId,
          encounter.patientId,
          id,
          input.code ?? null,
          input.description,
          input.clinicalStatus,
          input.certaintyCode ?? null,
          input.onsetDate ?? null,
          input.isPrimary,
          current.userId,
          supersedesId,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: supersedesId ? 'diagnosis_corrected' : 'diagnosis_added',
        entityType: 'diagnosis',
        entityId: row!.diagnosisId,
        patientId: encounter.patientId,
        reason: input.reason,
        afterJson: { diagnosisId: row!.diagnosisId, encounterId: id, supersedesId },
        ...meta,
      })
      return getEncounter(id, request, client)
    })
  }

  async function listPrescriptions(query: PrescriptionListQuery, request: FastifyRequest) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    const rows = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['p.tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (current.roleName === 'doctor') {
        if (!own) return []
        params.push(own)
        clauses.push('p.prescriber_id = $2')
      }
      if (query.patientId) {
        params.push(query.patientId)
        clauses.push(`p.patient_id = $${params.length}`)
      }
      if (query.encounterId) {
        params.push(query.encounterId)
        clauses.push(`p.encounter_id = $${params.length}`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`p.status = $${params.length}`)
      }
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const found = await many(
        client,
        `SELECT prescription_id AS "prescriptionId", patient_id AS "patientId", encounter_id AS "encounterId",
                prescriber_id AS "prescriberId", status, prescribed_at AS "prescribedAt",
                signed_at AS "signedAt", signed_by AS "signedBy", amends_prescription_id AS "amendsPrescriptionId"
           FROM prescriptions p WHERE ${clauses.join(' AND ')} ORDER BY p.prescribed_at DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: found.map((row) => row.patientId),
        endpoint: '/tenant/prescriptions',
        purpose: 'prescription_list',
        requestId: meta.requestId,
      })
      return found
    })
    return { items: rows.map(prescriptionDto), page: query.page, pageSize: query.pageSize }
  }

  async function getPrescription(id: string, request: FastifyRequest, tx?: PoolClient) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = tx ? await resolveDoctorId(tx, current) : await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return inTenant(tx, current.tenantId, async (client) => {
      const row = await one(
        client,
        `SELECT prescription_id AS "prescriptionId", patient_id AS "patientId", encounter_id AS "encounterId",
                prescriber_id AS "prescriberId", status, prescribed_at AS "prescribedAt", signed_at AS "signedAt",
                signed_by AS "signedBy", notes, reason, amends_prescription_id AS "amendsPrescriptionId"
           FROM prescriptions WHERE tenant_id = $1 AND prescription_id = $2`,
        [current.tenantId, id],
      )
      if (!row) fail(404, 'PRESCRIPTION_NOT_FOUND', 'الوصفة غير موجودة.')
      assertDoctorOwnership(current, row.prescriberId ?? null, own)
      const items = await many(
        client,
        `SELECT pi.item_id AS "itemId", pi.medication_id AS "medicationId",
                pi.medication_name AS "medicationName", pi.strength, pi.dose,
                pi.route_code AS "routeCode", pi.frequency_code AS "frequencyCode", pi.duration_days AS "durationDays",
                pi.quantity, pi.instructions, m.code AS "medicationCode", m.generic_name AS "genericName"
           FROM prescription_items pi
           LEFT JOIN medications m ON m.tenant_id = pi.tenant_id AND m.medication_id = pi.medication_id
          WHERE pi.tenant_id = $1 AND pi.prescription_id = $2 ORDER BY pi.created_at`,
        [current.tenantId, id],
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [row.patientId],
        endpoint: '/tenant/prescriptions/:id',
        purpose: 'prescription_detail',
        requestId: meta.requestId,
      })
      return {
        ...prescriptionDto(row),
        items: items.map((item) => ({
          id: item.itemId,
          medicationId: item.medicationId ?? null,
          medicationCode: item.medicationCode ?? null,
          genericName: item.genericName ?? null,
          medicationName: item.medicationName,
          strength: item.strength ?? null,
          dose: item.dose,
          routeCode: item.routeCode,
          frequencyCode: item.frequencyCode,
          durationDays: item.durationDays ?? null,
          quantity: item.quantity ?? null,
          instructions: item.instructions ?? null,
        })),
      }
    })
  }

  async function createPrescription(request: FastifyRequest, input: CreatePrescriptionInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, input.patientId, true)
      const encounter = await one(
        client,
        'SELECT patient_id AS "patientId", doctor_id AS "doctorId", status FROM encounters WHERE tenant_id = $1 AND encounter_id = $2',
        [current.tenantId, input.encounterId],
      )
      if (!encounter || encounter.patientId !== input.patientId) {
        fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة المحدد غير موجودة لهذا المريض.')
      }
      if (encounter.status !== 'signed') fail(409, 'ENCOUNTER_NOT_SIGNED', 'يجب توقيع الزيارة قبل إصدار الوصفة.')
      const own = await resolveDoctorId(client, current)
      assertDoctorOwnership(current, encounter.doctorId ?? null, own)
      const row = await one(
        client,
        `INSERT INTO prescriptions (tenant_id, patient_id, encounter_id, prescriber_id, status, notes)
         VALUES ($1, $2, $3, $4, 'draft', $5) RETURNING prescription_id AS "prescriptionId"`,
        [current.tenantId, input.patientId, input.encounterId, own, input.notes ?? null],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'prescription_created',
        entityType: 'prescription',
        entityId: row!.prescriptionId,
        patientId: input.patientId,
        reason: 'prescription_created',
        afterJson: { prescriptionId: row!.prescriptionId, status: 'draft' },
        ...meta,
      })
      return getPrescription(asText(row!.prescriptionId), request, client)
    })
  }

  async function addPrescriptionItem(request: FastifyRequest, id: string, input: AddPrescriptionItemInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const prescription = await one(
        client,
        'SELECT patient_id AS "patientId", prescriber_id AS "prescriberId", status FROM prescriptions WHERE tenant_id = $1 AND prescription_id = $2',
        [current.tenantId, id],
      )
      if (!prescription) fail(404, 'PRESCRIPTION_NOT_FOUND', 'الوصفة غير موجودة.')
      assertDoctorOwnership(current, prescription.prescriberId ?? null, own)
      if (prescription.status !== 'draft') fail(409, 'PRESCRIPTION_IMMUTABLE', 'لا يمكن تعديل وصفة موقعة.')
      const medicationId = asNullableText(input.medicationId)
      if (medicationId) {
        const medication = await one(
          client,
          'SELECT medication_id FROM medications WHERE tenant_id = $1 AND medication_id = $2 AND is_active = true',
          [current.tenantId, medicationId],
        )
        if (!medication) fail(400, 'INVALID_MEDICATION_REFERENCE', 'الدواء المحدد غير موجود في كتالوج العيادة.')
      }
      const prescriptionPatientId = asText(prescription.patientId)
      const decision = await evaluateContraindication(
        client,
        current.tenantId,
        prescriptionPatientId,
        medicationId,
        input.medicationName,
      )
      if (decision.resultCode === 'conflict') {
        // Persist the blocked decision outside the transaction that will be
        // rolled back by the rejection below.
        await withTenantTransaction(pools.tenant, current.tenantId, async (auditClient) => {
          await insertContraindicationCheck(auditClient, {
            tenantId: current.tenantId,
            patientId: prescriptionPatientId,
            prescriptionId: id,
            medicationId,
            medicationName: input.medicationName,
            decision,
            actorId: current.userId,
            requestId: meta.requestId,
          })
          await insertAudit(auditClient, {
            tenantId: current.tenantId,
            actorId: current.userId,
            action: 'prescription_item_add_blocked',
            entityType: 'prescription',
            entityId: id,
            patientId: prescriptionPatientId,
            reason: input.reason,
            afterJson: { blockedBy: 'contraindication', detailCode: decision.detailCode },
            ...meta,
          })
        })
        fail(409, 'PRESCRIPTION_CONTRAINDICATION', decision.reason)
      }
      await insertContraindicationCheck(client, {
        tenantId: current.tenantId,
        patientId: prescriptionPatientId,
        prescriptionId: id,
        medicationId,
        medicationName: input.medicationName,
        decision,
        actorId: current.userId,
        requestId: meta.requestId,
      })
      const row = await one(
        client,
        `INSERT INTO prescription_items (
           tenant_id, prescription_id, medication_id, medication_name, strength, dose, route_code, frequency_code,
           duration_days, quantity, instructions
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING item_id AS "itemId"`,
        [
          current.tenantId,
          id,
          input.medicationId ?? null,
          input.medicationName,
          input.strength ?? null,
          input.dose,
          input.routeCode,
          input.frequencyCode,
          input.durationDays ?? null,
          input.quantity ?? null,
          input.instructions ?? null,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'prescription_item_added',
        entityType: 'prescription_item',
        entityId: row!.itemId,
        patientId: prescription.patientId,
        reason: input.reason,
        afterJson: { itemId: row!.itemId, prescriptionId: id },
        ...meta,
      })
      return getPrescription(id, request, client)
    })
  }

  async function checkContraindication(request: FastifyRequest, id: string, input: ContraindicationCheckInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const prescription = await one<{ patientId: string; prescriberId: string | null; status: string }>(
        client,
        'SELECT patient_id AS "patientId", prescriber_id AS "prescriberId", status FROM prescriptions WHERE tenant_id = $1 AND prescription_id = $2',
        [current.tenantId, id],
      )
      if (!prescription) fail(404, 'PRESCRIPTION_NOT_FOUND', 'الوصفة غير موجودة.')
      assertDoctorOwnership(current, prescription.prescriberId ?? null, own)
      if (prescription.status !== 'draft') fail(409, 'PRESCRIPTION_IMMUTABLE', 'يمكن فحص التعارض قبل توقيع الوصفة فقط.')
      const medicationName = input.medicationName?.trim() || asText(input.medicationId)
      const decision = await evaluateContraindication(
        client,
        current.tenantId,
        prescription.patientId,
        input.medicationId ?? null,
        medicationName,
      )
      const checkId = await insertContraindicationCheck(client, {
        tenantId: current.tenantId,
        patientId: prescription.patientId,
        prescriptionId: id,
        medicationId: input.medicationId ?? null,
        medicationName,
        decision,
        actorId: current.userId,
        requestId: meta.requestId,
      })
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'contraindication_checked',
        entityType: 'contraindication_check',
        entityId: checkId,
        patientId: prescription.patientId,
        reason: input.reason,
        afterJson: {
          checkId,
          prescriptionId: id,
          resultCode: decision.resultCode,
          detailCode: decision.detailCode,
        },
        ...meta,
      })
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [prescription.patientId],
        endpoint: '/tenant/prescriptions/:id/contraindication-checks',
        purpose: 'contraindication_check',
        requestId: meta.requestId,
      })
      return {
        checkId,
        medicationId: input.medicationId ?? null,
        medicationName,
        resultCode: decision.resultCode,
        detailCode: decision.detailCode,
        reason: decision.reason,
        checkedAt: new Date().toISOString(),
      }
    })
  }

  async function listContraindicationChecks(request: FastifyRequest, id: string) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const prescription = await one<{ patientId: string; prescriberId: string | null }>(
        client,
        'SELECT patient_id AS "patientId", prescriber_id AS "prescriberId" FROM prescriptions WHERE tenant_id = $1 AND prescription_id = $2',
        [current.tenantId, id],
      )
      if (!prescription) fail(404, 'PRESCRIPTION_NOT_FOUND', 'الوصفة غير موجودة.')
      assertDoctorOwnership(current, prescription.prescriberId ?? null, own)
      const rows = await many(
        client,
        `SELECT check_id AS "checkId", medication_id AS "medicationId", medication_name AS "medicationName",
                result_code AS "resultCode", detail_code AS "detailCode", reason, checked_at AS "checkedAt"
           FROM contraindication_checks WHERE tenant_id = $1 AND prescription_id = $2 ORDER BY checked_at DESC`,
        [current.tenantId, id],
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [prescription.patientId],
        endpoint: '/tenant/prescriptions/:id/contraindication-checks',
        purpose: 'contraindication_check_list',
        requestId: meta.requestId,
      })
      return {
        items: rows.map((row) => ({
          checkId: asText(row.checkId),
          medicationId: row.medicationId ?? null,
          medicationName: asText(row.medicationName),
          resultCode: asText(row.resultCode),
          detailCode: asText(row.detailCode),
          reason: row.reason ?? null,
          checkedAt: iso(row.checkedAt),
        })),
      }
    })
  }

  async function signPrescription(request: FastifyRequest, id: string, input: SignInput) {
    assertRecentSigningSession(request)
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const prescription = await one(
        client,
        `SELECT p.patient_id AS "patientId", p.prescriber_id AS "prescriberId", p.status, e.status AS "encounterStatus"
           FROM prescriptions p JOIN encounters e ON e.tenant_id = p.tenant_id AND e.encounter_id = p.encounter_id
          WHERE p.tenant_id = $1 AND p.prescription_id = $2`,
        [current.tenantId, id],
      )
      if (!prescription) fail(404, 'PRESCRIPTION_NOT_FOUND', 'الوصفة غير موجودة.')
      assertDoctorOwnership(current, prescription.prescriberId ?? null, own)
      if (prescription.status !== 'draft') fail(409, 'PRESCRIPTION_IMMUTABLE', 'الوصفة موقعة بالفعل.')
      if (prescription.encounterStatus !== 'signed') fail(409, 'ENCOUNTER_NOT_SIGNED', 'يجب توقيع الزيارة قبل توقيع الوصفة.')
      const items = await many<{ medicationId: string | null; medicationName: string }>(
        client,
        `SELECT medication_id AS "medicationId", medication_name AS "medicationName"
           FROM prescription_items WHERE tenant_id = $1 AND prescription_id = $2 ORDER BY created_at`,
        [current.tenantId, id],
      )
      if (items.length === 0) fail(409, 'PRESCRIPTION_EMPTY', 'أضف دواءً واحداً على الأقل قبل التوقيع.')
      const decisions = []
      for (const item of items) {
        const decision = await evaluateContraindication(
          client,
          current.tenantId,
          asText(prescription.patientId),
          item.medicationId,
          asText(item.medicationName),
        )
        decisions.push({ item, decision })
      }
      const conflicts = decisions.filter((entry) => entry.decision.resultCode === 'conflict')
      if (conflicts.length > 0) {
        // Persist the blocked decision and audit in a separate transaction; the
        // signing transaction is rolled back by the failure below.
        await withTenantTransaction(pools.tenant, current.tenantId, async (auditClient) => {
          for (const { item, decision } of conflicts) {
            await insertContraindicationCheck(auditClient, {
              tenantId: current.tenantId,
              patientId: asText(prescription.patientId),
              prescriptionId: id,
              medicationId: item.medicationId,
              medicationName: asText(item.medicationName),
              decision,
              actorId: current.userId,
              requestId: meta.requestId,
            })
          }
          await insertAudit(auditClient, {
            tenantId: current.tenantId,
            actorId: current.userId,
            action: 'prescription_sign_blocked',
            entityType: 'prescription',
            entityId: id,
            patientId: prescription.patientId,
            reason: input.reason,
            afterJson: { blockedBy: 'contraindication', conflictCount: conflicts.length },
            ...meta,
          })
        })
        fail(409, 'PRESCRIPTION_CONTRAINDICATION', conflicts[0]!.decision.reason)
      }
      for (const { item, decision } of decisions) {
        await insertContraindicationCheck(client, {
          tenantId: current.tenantId,
          patientId: asText(prescription.patientId),
          prescriptionId: id,
          medicationId: item.medicationId,
          medicationName: asText(item.medicationName),
          decision,
          actorId: current.userId,
          requestId: meta.requestId,
        })
      }
      await client.query(
        `UPDATE prescriptions SET status = 'active', signed_by = $3, signed_at = now() WHERE tenant_id = $1 AND prescription_id = $2`,
        [current.tenantId, id, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'prescription_signed',
        entityType: 'prescription',
        entityId: id,
        patientId: prescription.patientId,
        reason: input.reason,
        beforeJson: { status: 'draft' },
        afterJson: { status: 'active', signedBy: current.userId },
        ...meta,
      })
      return getPrescription(id, request, client)
    })
  }

  async function amendPrescription(request: FastifyRequest, id: string, input: AmendPrescriptionInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const original = await one(
        client,
        `SELECT patient_id AS "patientId", encounter_id AS "encounterId", prescriber_id AS "prescriberId",
                status, signed_at AS "signedAt", notes
           FROM prescriptions WHERE tenant_id = $1 AND prescription_id = $2`,
        [current.tenantId, id],
      )
      if (!original) fail(404, 'PRESCRIPTION_NOT_FOUND', 'الوصفة غير موجودة.')
      assertDoctorOwnership(current, original.prescriberId ?? null, own)
      if (!original.signedAt) fail(409, 'PRESCRIPTION_NOT_SIGNED', 'لا يمكن تعديل وصفة غير موقعة.');
      const amended = await one(
        client,
        'SELECT prescription_id FROM prescriptions WHERE tenant_id = $1 AND amends_prescription_id = $2',
        [current.tenantId, id],
      )
      if (amended) fail(409, 'PRESCRIPTION_ALREADY_AMENDED', 'تم إصدار نسخة مصححة من هذه الوصفة بالفعل.')
      // A correction is a new draft. It must pass the same signing step-up and
      // contraindication re-check as any other prescription; creating a signed
      // active copy here would bypass both controls.
      const status =
        input.action === 'correct'
          ? 'draft'
          : input.action === 'void'
            ? 'void'
            : input.action === 'complete'
              ? 'completed'
              : 'discontinued'
      const row = await one(
        client,
        `INSERT INTO prescriptions (
           tenant_id, patient_id, encounter_id, prescriber_id, status, prescribed_at,
           signed_by, signed_at, notes, reason, amends_prescription_id
         ) VALUES ($1, $2, $3, $4, $5::varchar(20), now(),
           CASE WHEN $5::varchar(20) = 'draft' THEN NULL ELSE $9::uuid END,
           CASE WHEN $5::varchar(20) = 'draft' THEN NULL ELSE now() END,
           $6, $7, $8)
         RETURNING prescription_id AS "prescriptionId"`,
        [
          current.tenantId,
          original.patientId,
          original.encounterId,
          original.prescriberId ?? own,
          status,
          input.notes ?? original.notes,
          input.reason,
          id,
          current.userId,
        ],
      )
      if (input.action === 'correct') {
        await client.query(
          `INSERT INTO prescription_items (
             tenant_id, prescription_id, medication_id, medication_name, strength, dose, route_code, frequency_code,
             duration_days, quantity, instructions
           )
           SELECT tenant_id, $3, medication_id, medication_name, strength, dose, route_code, frequency_code,
                  duration_days, quantity, instructions
             FROM prescription_items WHERE tenant_id = $1 AND prescription_id = $2`,
          [current.tenantId, id, row!.prescriptionId],
        )
      }
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'prescription_amended',
        entityType: 'prescription',
        entityId: row!.prescriptionId,
        patientId: original.patientId,
        reason: input.reason,
        beforeJson: { prescriptionId: id, status: original.status },
        afterJson: { prescriptionId: row!.prescriptionId, status, amendsPrescriptionId: id },
        ...meta,
      })
      return getPrescription(asText(row!.prescriptionId), request, client)
    })
  }

  async function listLabOrders(query: LabOrderListQuery, request: FastifyRequest) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    const rows = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (current.roleName === 'doctor') {
        if (!own) return []
        params.push(own)
        clauses.push('ordered_by = $2')
      }
      if (query.patientId) {
        params.push(query.patientId)
        clauses.push(`patient_id = $${params.length}`)
      }
      if (query.encounterId) {
        params.push(query.encounterId)
        clauses.push(`encounter_id = $${params.length}`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`status = $${params.length}`)
      }
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const found = await many(
        client,
        `SELECT lab_order_id AS "labOrderId", patient_id AS "patientId", encounter_id AS "encounterId",
                ordered_by AS "orderedBy", test_name AS "testName", test_code AS "testCode",
                priority_code AS "priorityCode", status, notes, ordered_at AS "orderedAt",
                completed_at AS "completedAt", cancelled_at AS "cancelledAt",
                cancellation_reason AS "cancellationReason"
           FROM lab_orders WHERE ${clauses.join(' AND ')} ORDER BY ordered_at DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: found.map((row) => row.patientId),
        endpoint: '/tenant/lab-orders',
        purpose: 'lab_order_list',
        requestId: meta.requestId,
      })
      return found
    })
    return { items: rows.map(labOrderDto), page: query.page, pageSize: query.pageSize }
  }

  async function getLabOrder(id: string, request: FastifyRequest, tx?: PoolClient) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = tx
      ? await resolveDoctorId(tx, current)
      : await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return inTenant(tx, current.tenantId, async (client) => {
      const row = await one(
        client,
        `SELECT lab_order_id AS "labOrderId", patient_id AS "patientId", encounter_id AS "encounterId",
                ordered_by AS "orderedBy", test_name AS "testName", test_code AS "testCode",
                priority_code AS "priorityCode", status, notes, ordered_at AS "orderedAt",
                completed_at AS "completedAt", cancelled_at AS "cancelledAt",
                cancellation_reason AS "cancellationReason"
           FROM lab_orders WHERE tenant_id = $1 AND lab_order_id = $2`,
        [current.tenantId, id],
      )
      if (!row) fail(404, 'LAB_ORDER_NOT_FOUND', 'طلب التحليل غير موجود.')
      assertDoctorOwnership(current, row.orderedBy ?? null, own)
      const events = await many(
        client,
        `SELECT event_id AS "eventId", from_status AS "fromStatus", to_status AS "toStatus",
                reason, actor_id AS "actorId", created_at AS "createdAt"
           FROM lab_order_events WHERE tenant_id = $1 AND lab_order_id = $2 ORDER BY created_at`,
        [current.tenantId, id],
      )
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [row.patientId],
        endpoint: '/tenant/lab-orders/:id',
        purpose: 'lab_order_detail',
        requestId: meta.requestId,
      })
      return {
        ...labOrderDto(row),
        events: events.map((event) => ({
          id: event.eventId,
          fromStatus: event.fromStatus ?? null,
          toStatus: event.toStatus,
          reason: event.reason ?? null,
          at: iso(event.createdAt),
        })),
      }
    })
  }

  async function createLabOrder(request: FastifyRequest, input: CreateLabOrderInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, input.patientId, true)
      const own = await resolveDoctorId(client, current)
      if (input.encounterId) {
        const encounter = await one(
          client,
          'SELECT patient_id AS "patientId", doctor_id AS "doctorId" FROM encounters WHERE tenant_id = $1 AND encounter_id = $2',
          [current.tenantId, input.encounterId],
        )
        if (!encounter || encounter.patientId !== input.patientId) {
          fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة المحدد غير موجودة لهذا المريض.')
        }
        assertDoctorOwnership(current, encounter.doctorId ?? null, own)
      }
      if (current.roleName === 'doctor' && !own) {
        fail(404, 'LAB_ORDER_NOT_FOUND', 'طلب التحليل غير موجود.')
      }
      const row = await one(
        client,
        `INSERT INTO lab_orders (tenant_id, patient_id, encounter_id, ordered_by, test_name, test_code, priority_code, notes)
         VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, $8) RETURNING lab_order_id AS "labOrderId"`,
        [
          current.tenantId,
          input.patientId,
          input.encounterId ?? null,
          own,
          input.testName,
          input.testCode ?? null,
          input.priorityCode,
          input.notes ?? null,
        ],
      )
      await client.query(
        `INSERT INTO lab_order_events (tenant_id, lab_order_id, from_status, to_status, actor_id, reason, request_id)
         VALUES ($1, $2, NULL, 'ordered', $3, $4, $5)`,
        [current.tenantId, row!.labOrderId, current.userId, 'lab_order_created', meta.requestId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'lab_order_created',
        entityType: 'lab_order',
        entityId: row!.labOrderId,
        patientId: input.patientId,
        reason: 'lab_order_created',
        afterJson: { labOrderId: row!.labOrderId, status: 'ordered' },
        ...meta,
      })
      return getLabOrder(asText(row!.labOrderId), request, client)
    })
  }

  async function changeLabOrderStatus(request: FastifyRequest, id: string, input: ChangeLabOrderStatusInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`lab-order:${current.tenantId}:${id}`])
      const before = await one(
        client,
        `SELECT patient_id AS "patientId", ordered_by AS "orderedBy", status
           FROM lab_orders WHERE tenant_id = $1 AND lab_order_id = $2`,
        [current.tenantId, id],
      )
      if (!before) fail(404, 'LAB_ORDER_NOT_FOUND', 'طلب التحليل غير موجود.')
      assertDoctorOwnership(current, before.orderedBy ?? null, own)
      const from = before.status as string
      if (!labTransitions[from]?.includes(input.status)) {
        fail(409, 'LAB_ORDER_TRANSITION_INVALID', 'لا يمكن إجراء هذا التغيير على طلب التحليل في حالته الحالية.')
      }
      const reason = input.reason ?? 'lab_order_status_changed'
      const updated = await one(
        client,
        `UPDATE lab_orders SET status = $3::text,
                completed_at = CASE WHEN $3::text = 'completed' THEN now() ELSE completed_at END,
                cancelled_at = CASE WHEN $3::text = 'cancelled' THEN now() ELSE cancelled_at END,
                cancellation_reason = CASE WHEN $3::text = 'cancelled' THEN $4 ELSE cancellation_reason END
          WHERE tenant_id = $1 AND lab_order_id = $2 AND status = $5
          RETURNING status`,
        [current.tenantId, id, input.status, input.status === 'cancelled' ? reason : null, from],
      )
      if (!updated) fail(409, 'LAB_ORDER_TRANSITION_INVALID', 'لا يمكن إجراء هذا التغيير على طلب التحليل في حالته الحالية.')
      await client.query(
        `INSERT INTO lab_order_events (tenant_id, lab_order_id, from_status, to_status, actor_id, reason, request_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [current.tenantId, id, from, input.status, current.userId, reason, meta.requestId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'lab_order_status_changed',
        entityType: 'lab_order',
        entityId: id,
        patientId: before.patientId,
        reason,
        beforeJson: { status: from },
        afterJson: { status: input.status },
        ...meta,
      })
      return getLabOrder(id, request, client)
    })
  }

  async function listAllergies(request: FastifyRequest, patientId: string, query: AllergyListQuery) {
    return withPatientRead(request, patientId, 'allergies', async ({ client, current, ownDoctorId, patient }) => {
      await assertDoctorPatientAccess(client, current, patient.patientId, ownDoctorId)
      const { limit, offset } = pagination(query)
      const rows = await many(
        client,
        `${allergySelect} WHERE a.tenant_id = $1 AND a.patient_id = $2
         ORDER BY a.recorded_at DESC LIMIT $3 OFFSET $4`,
        [current.tenantId, patient.patientId, limit, offset],
      )
      return { items: rows.map(allergyDto), page: query.page, pageSize: query.pageSize }
    })
  }

  async function createAllergy(request: FastifyRequest, patientId: string, input: CreateAllergyInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, patientId, true)
      const own = await resolveDoctorId(client, current)
      await assertDoctorPatientAccess(client, current, patientId, own)
      if (input.supersedesId) {
        const previous = await one(
          client,
          `SELECT a.allergy_id AS "allergyId", a.patient_id AS "patientId",
                  (SELECT a2.allergy_id FROM allergies a2 WHERE a2.tenant_id = a.tenant_id
                    AND a2.supersedes_id = a.allergy_id LIMIT 1) AS "supersededById"
             FROM allergies a WHERE a.tenant_id = $1 AND a.allergy_id = $2`,
          [current.tenantId, input.supersedesId],
        )
        if (!previous || previous.patientId !== patientId) {
          fail(404, 'ALLERGY_NOT_FOUND', 'الحساسية المحددة غير موجودة لهذا المريض.')
        }
        if (previous.supersededById) fail(409, 'ALLERGY_SUPERSEDED', 'تم تصحيح هذا السجل بالفعل.')
      }
      const duplicate = await one(
        client,
        `SELECT a.allergy_id AS "allergyId" FROM allergies a
          WHERE a.tenant_id = $1 AND a.patient_id = $2 AND lower(a.substance) = lower($3)
            AND NOT EXISTS (
              SELECT 1 FROM allergies s WHERE s.tenant_id = a.tenant_id AND s.supersedes_id = a.allergy_id
            )
          LIMIT 1`,
        [current.tenantId, patientId, input.substance],
      )
      if (duplicate && duplicate.allergyId !== input.supersedesId) {
        fail(409, 'ACTIVE_ALLERGY_EXISTS', 'يوجد سجل حساسية نشط لهذه المادة؛ استخدم التصحيح بدلاً من ذلك.')
      }
      const row = await one(
        client,
        `INSERT INTO allergies (
           tenant_id, patient_id, substance, reaction, severity_code, critical_flag,
           recorded_by, supersedes_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid)
         RETURNING allergy_id AS "allergyId", patient_id AS "patientId", substance, reaction,
                   severity_code AS "severityCode", critical_flag AS "criticalFlag",
                   verified_by AS "verifiedBy", verified_at AS "verifiedAt",
                   recorded_by AS "recordedBy", recorded_at AS "recordedAt",
                   supersedes_id AS "supersedesId", created_at AS "createdAt"`,
        [
          current.tenantId,
          patientId,
          input.substance,
          input.reaction ?? null,
          input.severityCode,
          input.criticalFlag,
          current.userId,
          input.supersedesId ?? null,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: input.supersedesId ? 'allergy_corrected' : 'allergy_recorded',
        entityType: 'allergy',
        entityId: row!.allergyId,
        patientId,
        reason: input.reason,
        afterJson: { allergyId: row!.allergyId, severityCode: input.severityCode, supersedesId: input.supersedesId ?? null },
        ...meta,
      })
      return allergyDto({ ...row, supersededById: null })
    })
  }

  async function verifyAllergy(request: FastifyRequest, id: string, input: VerifyAllergyInput) {
    assertRecentSigningSession(request)
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const row = await one(
        client,
        `${allergySelect} WHERE a.tenant_id = $1 AND a.allergy_id = $2 FOR UPDATE OF a`,
        [current.tenantId, id],
      )
      if (!row) fail(404, 'ALLERGY_NOT_FOUND', 'السجل الطبي المطلوب غير موجود.')
      const own = await resolveDoctorId(client, current)
      await assertDoctorPatientAccess(client, current, asText(row.patientId), own)
      if (row.isVerified) fail(409, 'ALLERGY_ALREADY_VERIFIED', 'تم اعتماد هذه الحساسية بالفعل.')
      if (row.supersededById) fail(409, 'ALLERGY_SUPERSEDED', 'لا يمكن اعتماد نسخة تم تصحيحها.')
      await client.query("SELECT set_config('app.allergy_verification', '1', true)")
      const updated = await one(
        client,
        `UPDATE allergies SET verified_by = $3, verified_at = now()
          WHERE tenant_id = $1 AND allergy_id = $2
          RETURNING verified_by AS "verifiedBy", verified_at AS "verifiedAt"`,
        [current.tenantId, id, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'allergy_verified',
        entityType: 'allergy',
        entityId: id,
        patientId: asText(row.patientId),
        reason: input.reason,
        beforeJson: { verified: false },
        afterJson: { verified: true },
        ...meta,
      })
      return allergyDto({ ...row, verifiedBy: updated!.verifiedBy, verifiedAt: updated!.verifiedAt })
    })
  }

  async function listObservations(request: FastifyRequest, patientId: string, query: ObservationListQuery) {
    return withPatientRead(request, patientId, 'observations', async ({ client, current, ownDoctorId, patient }) => {
      await assertDoctorPatientAccess(client, current, patient.patientId, ownDoctorId)
      const clauses = ['o.tenant_id = $1', 'o.patient_id = $2']
      const params: unknown[] = [current.tenantId, patient.patientId]
      if (current.roleName === 'doctor') {
        clauses.push('e.doctor_id = $3')
        params.push(ownDoctorId)
      }
      if (query.encounterId) {
        params.push(query.encounterId)
        clauses.push(`o.encounter_id = $${params.length}`)
      }
      if (query.sourceCode) {
        params.push(query.sourceCode)
        clauses.push(`o.source_code = $${params.length}`)
      }
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const rows = await many(
        client,
        `${observationSelect} LEFT JOIN encounters e ON e.tenant_id = o.tenant_id AND e.encounter_id = o.encounter_id
          WHERE ${clauses.join(' AND ')} ORDER BY o.recorded_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      return { items: rows.map(observationDto), page: query.page, pageSize: query.pageSize }
    })
  }

  async function createObservation(request: FastifyRequest, input: CreateObservationInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, input.patientId, true)
      const own = await resolveDoctorId(client, current)
      if (input.encounterId) {
        const encounter = await one(
          client,
          `SELECT patient_id AS "patientId", doctor_id AS "doctorId", status
             FROM encounters WHERE tenant_id = $1 AND encounter_id = $2`,
          [current.tenantId, input.encounterId],
        )
        if (!encounter || encounter.patientId !== input.patientId) {
          fail(404, 'ENCOUNTER_NOT_FOUND', 'الزيارة المحدد غير موجودة لهذا المريض.')
        }
        assertDoctorOwnership(current, encounter.doctorId ?? null, own)
        if (asText(encounter.status) === 'signed') {
          fail(409, 'ENCOUNTER_SIGNED_IMMUTABLE', 'لا يمكن إضافة قياس إلى زيارة موقعة.')
        }
      } else {
        await assertDoctorPatientAccess(client, current, input.patientId, own)
      }
      if (input.supersedesId) {
        const previous = await one(
          client,
          `SELECT o.observation_id AS "observationId", o.patient_id AS "patientId",
                  (SELECT o2.observation_id FROM observations o2 WHERE o2.tenant_id = o.tenant_id
                    AND o2.supersedes_id = o.observation_id LIMIT 1) AS "supersededById"
             FROM observations o WHERE o.tenant_id = $1 AND o.observation_id = $2`,
          [current.tenantId, input.supersedesId],
        )
        if (!previous || previous.patientId !== input.patientId) {
          fail(404, 'OBSERVATION_NOT_FOUND', 'القياس المحدد غير موجود لهذا المريض.')
        }
        if (previous.supersededById) fail(409, 'OBSERVATION_SUPERSEDED', 'تم تصحيح هذا القياس بالفعل.')
      }
      const row = await one(
        client,
        `INSERT INTO observations (
           tenant_id, patient_id, encounter_id, code, value_text, unit, source_code,
           recorded_by, supersedes_id
         ) VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, $8, $9::uuid)
         RETURNING observation_id AS "observationId", patient_id AS "patientId",
                   encounter_id AS "encounterId", code, value_text AS "valueText", unit,
                   source_code AS "sourceCode", recorded_by AS "recordedBy",
                   recorded_at AS "recordedAt", supersedes_id AS "supersedesId", created_at AS "createdAt"`,
        [
          current.tenantId,
          input.patientId,
          input.encounterId ?? null,
          input.code,
          input.value,
          input.unit ?? null,
          input.sourceCode,
          current.userId,
          input.supersedesId ?? null,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: input.supersedesId ? 'observation_corrected' : 'observation_recorded',
        entityType: 'observation',
        entityId: row!.observationId,
        patientId: input.patientId,
        reason: input.reason,
        afterJson: { observationId: row!.observationId, sourceCode: input.sourceCode, supersedesId: input.supersedesId ?? null },
        ...meta,
      })
      return observationDto({ ...row, supersededById: null })
    })
  }

  async function listDocuments(request: FastifyRequest, patientId: string, query: DocumentListQuery) {
    return withPatientRead(request, patientId, 'documents', async ({ client, current, ownDoctorId, patient }) => {
      await assertDoctorPatientAccess(client, current, patient.patientId, ownDoctorId)
      const params: unknown[] = [current.tenantId, patient.patientId]
      const doctorClause =
        current.roleName === 'doctor'
          ? ` AND EXISTS (
               SELECT 1 FROM encounters e WHERE e.tenant_id = d.tenant_id
                 AND e.patient_id = d.patient_id AND e.doctor_id = $3
             )`
          : ''
      if (current.roleName === 'doctor') params.push(ownDoctorId)
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const rows = await many(
        client,
        `${documentSelect} WHERE d.tenant_id = $1 AND d.patient_id = $2${doctorClause}
         ORDER BY d.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      return { items: rows.map(patientDocumentDto), page: query.page, pageSize: query.pageSize }
    })
  }

  async function createDocument(request: FastifyRequest, patientId: string, input: CreateDocumentInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertPatient(client, current.tenantId, patientId, true)
      const own = await resolveDoctorId(client, current)
      await assertDoctorPatientAccess(client, current, patientId, own)
      const existing = await one(
        client,
        'SELECT file_id FROM file_objects WHERE storage_key = $1',
        [input.storageKey],
      )
      if (existing) fail(409, 'STORAGE_KEY_EXISTS', 'معرّف الكائن المستخدم بالفعل.')
      const file = await one(
        client,
        `INSERT INTO file_objects (
           tenant_id, storage_bucket, storage_key, mime_type, size_bytes, checksum_sha256,
           scan_status, upload_status, uploaded_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'registered', $7)
         RETURNING file_id AS "fileId", scan_status AS "scanStatus", upload_status AS "uploadStatus"`,
        [
          current.tenantId,
          input.storageBucket,
          input.storageKey,
          input.mimeType,
          input.sizeBytes,
          input.checksumSha256,
          current.userId,
        ],
      )
      const document = await one(
        client,
        `INSERT INTO patient_documents (
           tenant_id, patient_id, file_id, category_code, title, document_date, is_confidential, linked_by
         ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8)
         RETURNING document_id AS "documentId", patient_id AS "patientId", file_id AS "fileId",
                   category_code AS "categoryCode", title, document_date AS "documentDate",
                   is_confidential AS "isConfidential", linked_by AS "linkedBy", created_at AS "createdAt"`,
        [
          current.tenantId,
          patientId,
          file!.fileId,
          input.categoryCode,
          input.title,
          input.documentDate ?? null,
          input.isConfidential,
          current.userId,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'document_linked',
        entityType: 'patient_document',
        entityId: document!.documentId,
        patientId,
        reason: input.reason,
        afterJson: {
          documentId: document!.documentId,
          fileId: file!.fileId,
          scanStatus: file!.scanStatus,
          uploadStatus: file!.uploadStatus,
        },
        ...meta,
      })
      return patientDocumentDto({
        ...document,
        scanStatus: file!.scanStatus,
        uploadStatus: file!.uploadStatus,
      })
    })
  }

  async function listMedications(query: MedicationListQuery, request: FastifyRequest) {
    const current = actor(request)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (query.active === 'active') clauses.push('is_active = true')
      if (query.search) {
        params.push(`%${query.search}%`)
        const index = params.length
        clauses.push(`(display_name ILIKE $${index} OR generic_name ILIKE $${index} OR code ILIKE $${index})`)
      }
      const where = clauses.join(' AND ')
      const total = await one<{ total: number }>(
        client,
        `SELECT count(*)::int AS total FROM medications WHERE ${where}`,
        params,
      )
      const rows = await many(
        client,
        `SELECT medication_id AS "medicationId", code, display_name AS "displayName",
                generic_name AS "genericName", strength, form_code AS "formCode", is_active AS "isActive"
           FROM medications WHERE ${where} ORDER BY display_name LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, query.pageSize, (query.page - 1) * query.pageSize],
      )
      return {
        items: rows.map((row) => ({
          id: asText(row.medicationId),
          code: asText(row.code),
          displayName: asText(row.displayName),
          genericName: asText(row.genericName),
          strength: row.strength ?? null,
          formCode: row.formCode ?? null,
          isActive: Boolean(row.isActive),
        })),
        page: query.page,
        pageSize: query.pageSize,
        total: num(total?.total),
      }
    })
  }

  async function listLabResults(query: LabResultListQuery, request: FastifyRequest) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['lr.tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (current.roleName === 'doctor') {
        if (!own) return { items: [], page: query.page, pageSize: query.pageSize, total: 0 }
        params.push(own)
        clauses.push(
          `EXISTS (SELECT 1 FROM lab_orders lo WHERE lo.tenant_id = lr.tenant_id AND lo.lab_order_id = lr.lab_order_id AND lo.ordered_by = $2)`,
        )
      }
      if (query.patientId) {
        params.push(query.patientId)
        clauses.push(`lr.patient_id = $${params.length}`)
      }
      if (query.labOrderId) {
        params.push(query.labOrderId)
        clauses.push(`lr.lab_order_id = $${params.length}`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`lr.status = $${params.length}`)
      }
      const where = clauses.join(' AND ')
      const total = await one<{ total: number }>(
        client,
        `SELECT count(*)::int AS total FROM lab_results lr WHERE ${where}`,
        params,
      )
      const rows = await many(
        client,
        `SELECT lr.result_id AS "resultId", lr.patient_id AS "patientId", lr.lab_order_id AS "labOrderId",
                lr.test_code AS "testCode", lr.value_text AS "valueText", lr.unit,
                lr.reference_range AS "referenceRange", lr.flag_code AS "flagCode", lr.status,
                lr.recorded_by AS "recordedBy", lr.recorded_at AS "recordedAt",
                lr.verified_by AS "verifiedBy", lr.verified_at AS "verifiedAt",
                lr.supersedes_id AS "supersedesId", lr.created_at AS "createdAt",
                (SELECT test_name FROM lab_orders lo
                  WHERE lo.tenant_id = lr.tenant_id AND lo.lab_order_id = lr.lab_order_id) AS "testName",
                (SELECT result_id FROM lab_results correction
                  WHERE correction.tenant_id = lr.tenant_id AND correction.supersedes_id = lr.result_id LIMIT 1) AS "supersededById"
           FROM lab_results lr WHERE ${where}
          ORDER BY lr.recorded_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, query.pageSize, (query.page - 1) * query.pageSize],
      )
      const patientIds = rows.map((row) => row.patientId)
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds,
        endpoint: '/tenant/lab-results',
        purpose: 'lab_result_list',
        requestId: meta.requestId,
      })
      return {
        items: rows.map(labResultDto),
        page: query.page,
        pageSize: query.pageSize,
        total: num(total?.total),
      }
    })
  }

  async function createLabResult(request: FastifyRequest, input: CreateLabResultInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const order = await one<{ patientId: string; orderedBy: string | null; status: string }>(
        client,
        'SELECT patient_id AS "patientId", ordered_by AS "orderedBy", status FROM lab_orders WHERE tenant_id = $1 AND lab_order_id = $2',
        [current.tenantId, input.labOrderId],
      )
      if (!order || asText(order.patientId) !== input.patientId) {
        fail(404, 'LAB_ORDER_NOT_FOUND', 'طلب التحليل المحدد غير موجود لهذا المريض.')
      }
      assertDoctorOwnership(current, order.orderedBy ?? null, own)
      if (asText(order.status) === 'cancelled') fail(409, 'LAB_ORDER_CANCELLED', 'لا يمكن إضافة نتائج لطلب تحليل ملغي.')
      await assertPatient(client, current.tenantId, input.patientId, true)
      if (input.supersedesId) {
        const previous = await one(
          client,
          `SELECT result_id FROM lab_results
            WHERE tenant_id = $1 AND result_id = $2 AND patient_id = $3 AND lab_order_id = $4`,
          [current.tenantId, input.supersedesId, input.patientId, input.labOrderId],
        )
        if (!previous) fail(400, 'INVALID_SUPERSEDES_REFERENCE', 'النتيجة التي يتم تصحيحها غير موجودة لهذا الطلب.')
        const alreadySuperseded = await one(
          client,
          'SELECT result_id FROM lab_results WHERE tenant_id = $1 AND supersedes_id = $2',
          [current.tenantId, input.supersedesId],
        )
        if (alreadySuperseded) fail(409, 'RESULT_ALREADY_SUPERSEDED', 'تم إصدار تصحيح لهذه النتيجة بالفعل.')
      }
      const row = await one(
        client,
        `INSERT INTO lab_results (
           tenant_id, patient_id, lab_order_id, test_code, value_text, unit, reference_range, flag_code,
           recorded_by, supersedes_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING result_id AS "resultId", patient_id AS "patientId", lab_order_id AS "labOrderId",
                   test_code AS "testCode", value_text AS "valueText", unit, reference_range AS "referenceRange",
                   flag_code AS "flagCode", status, recorded_by AS "recordedBy", recorded_at AS "recordedAt",
                   verified_by AS "verifiedBy", verified_at AS "verifiedAt", supersedes_id AS "supersedesId",
                   created_at AS "createdAt"`,
        [
          current.tenantId,
          input.patientId,
          input.labOrderId,
          input.testCode ?? null,
          input.valueText,
          input.unit ?? null,
          input.referenceRange ?? null,
          input.flagCode,
          current.userId,
          input.supersedesId ?? null,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'lab_result_recorded',
        entityType: 'lab_result',
        entityId: row!.resultId,
        patientId: input.patientId,
        reason: 'lab_result_recorded',
        afterJson: { resultId: row!.resultId, labOrderId: input.labOrderId, status: 'preliminary' },
        ...meta,
      })
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [input.patientId],
        endpoint: '/tenant/lab-results',
        purpose: 'lab_result_record',
        requestId: meta.requestId,
      })
      return labResultDto(await enrichLabResult(client, current.tenantId, asText(row!.resultId), row!))
    })
  }

  async function verifyLabResult(request: FastifyRequest, id: string, input: VerifyLabResultInput) {
    assertRecentSigningSession(request)
    const current = actor(request)
    const meta = requestMeta(request, config)
    const own = await withTenantTransaction(pools.tenant, current.tenantId, (client) => resolveDoctorId(client, current))
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const result = await one<{ patientId: string; labOrderId: string; status: string }>(
        client,
        'SELECT patient_id AS "patientId", lab_order_id AS "labOrderId", status FROM lab_results WHERE tenant_id = $1 AND result_id = $2',
        [current.tenantId, id],
      )
      if (!result) fail(404, 'LAB_RESULT_NOT_FOUND', 'نتيجة التحليل غير موجودة.')
      const order = await one<{ orderedBy: string | null }>(
        client,
        'SELECT ordered_by AS "orderedBy" FROM lab_orders WHERE tenant_id = $1 AND lab_order_id = $2',
        [current.tenantId, result.labOrderId],
      )
      assertDoctorOwnership(current, order?.orderedBy ?? null, own)
      if (asText(result.status) === 'verified') fail(409, 'LAB_RESULT_IMMUTABLE', 'نتيجة التحليل موثقة ولا يمكن تعديلها.')
      await client.query("SELECT set_config('app.lab_verification', '1', true)")
      const verified = await one(
        client,
        `UPDATE lab_results SET status = 'verified', verified_by = $3, verified_at = now()
          WHERE tenant_id = $1 AND result_id = $2
          RETURNING result_id AS "resultId", patient_id AS "patientId", lab_order_id AS "labOrderId",
                    test_code AS "testCode", value_text AS "valueText", unit, reference_range AS "referenceRange",
                    flag_code AS "flagCode", status, recorded_by AS "recordedBy", recorded_at AS "recordedAt",
                    verified_by AS "verifiedBy", verified_at AS "verifiedAt", supersedes_id AS "supersedesId",
                    created_at AS "createdAt"`,
        [current.tenantId, id, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'lab_result_verified',
        entityType: 'lab_result',
        entityId: id,
        patientId: result.patientId,
        reason: input.reason,
        beforeJson: { status: 'preliminary' },
        afterJson: { status: 'verified', verifiedBy: current.userId },
        ...meta,
      })
      await logAccess(client, {
        tenantId: current.tenantId,
        userId: current.userId,
        patientIds: [result.patientId],
        endpoint: '/tenant/lab-results/:id/verify',
        purpose: 'lab_result_verify',
        requestId: meta.requestId,
      })
      return labResultDto(await enrichLabResult(client, current.tenantId, id, verified!))
    })
  }

  return {
    listPatients,
    getPatient,
    createPatient,
    updatePatient,
    changePatientStatus,
    getPatientTimeline,
    getPatientRecord,
    listAllergies,
    createAllergy,
    verifyAllergy,
    listObservations,
    createObservation,
    listDocuments,
    createDocument,
    listAppointments,
    getAppointment,
    createAppointment,
    updateAppointment,
    changeAppointmentStatus,
    checkInAppointment,
    listAppointmentEvents,
    listEncounters,
    getEncounter,
    createEncounter,
    updateEncounterDraft,
    signEncounter,
    addNote,
    addDiagnosis,
    listPrescriptions,
    getPrescription,
    createPrescription,
    addPrescriptionItem,
    checkContraindication,
    listContraindicationChecks,
    signPrescription,
    amendPrescription,
    listMedications,
    listLabOrders,
    getLabOrder,
    createLabOrder,
    changeLabOrderStatus,
    listLabResults,
    createLabResult,
    verifyLabResult,
  }
}

export type ClinicalService = ReturnType<typeof createClinicalService>
