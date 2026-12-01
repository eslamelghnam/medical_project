import { z } from 'zod'

const uuid = z.string().uuid()
const reason = z.string().trim().min(8, 'A reason is required').max(500)
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()), 'Invalid date')
// Clinic-local wall time. The server resolves it with the clinic timezone,
// never with the browser timezone or an unvalidated client-supplied offset.
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, 'Use YYYY-MM-DDTHH:mm')
  .refine((value) => !Number.isNaN(new Date(`${value}:00Z`).getTime()), 'Invalid date and time')

const patientStatus = z.enum(['active', 'inactive'])
const appointmentStatus = z.enum(['waiting', 'in_examination', 'completed', 'cancelled', 'no_show'])
const noteType = z.enum(['chief_complaint', 'history', 'examination', 'assessment', 'plan', 'note', 'correction'])
const genderCode = z.enum(['male', 'female', 'other', 'unknown'])
const bloodTypeCode = z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'])
const certaintyCode = z.enum(['confirmed', 'probable', 'possible', 'suspected'])
const icd10Code = z.string().regex(/^[A-TV-Z][0-9][0-9AB](\.[0-9A-Z]{1,4})?$/, 'Invalid ICD-10 code format')
const allergySeverity = z.enum(['mild', 'moderate', 'severe'])
const observationSource = z.enum(['real', 'demo'])
const observationCode = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Invalid observation code')
const documentCategory = z.enum(['lab_report', 'imaging', 'referral', 'discharge_summary', 'consent', 'other'])
const sha256 = z.string().regex(/^[a-f0-9]{64}$/, 'Invalid SHA-256 checksum')

const paginationFields = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
}

export const patientListQuerySchema = z.object({
  ...paginationFields,
  search: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'inactive', 'deceased', 'merged']).optional(),
  sort: z.enum(['name', 'created', 'mrn']).default('created'),
})

export const createPatientBodySchema = z.strictObject({
  fullName: z.string().trim().min(2).max(200),
  phoneE164: z.string().trim().regex(/^\+[1-9][0-9]{7,14}$/).optional(),
  email: z.string().trim().email().max(254).optional(),
  address: z.string().trim().max(300).optional(),
  dateOfBirth: isoDate.optional(),
  genderCode: genderCode.optional(),
  bloodTypeCode: bloodTypeCode.optional(),
  // Optional source identifier. It is HMAC-hashed with a server secret and is
  // never used as a URL parameter. Phone alone is never a uniqueness key.
  nationalId: z.string().trim().min(4).max(64).optional(),
  reason,
})

export const updatePatientBodySchema = z
  .strictObject({
    fullName: z.string().trim().min(2).max(200).optional(),
    phoneE164: z.string().trim().regex(/^\+[1-9][0-9]{7,14}$/).nullable().optional(),
    email: z.string().trim().email().max(254).nullable().optional(),
    address: z.string().trim().max(300).nullable().optional(),
    dateOfBirth: isoDate.nullable().optional(),
    genderCode: genderCode.nullable().optional(),
    bloodTypeCode: bloodTypeCode.nullable().optional(),
    nationalId: z.string().trim().min(4).max(64).nullable().optional(),
    reason,
  })
  .refine(
    (value) =>
      Boolean(
        value.fullName ||
          value.phoneE164 !== undefined ||
          value.email !== undefined ||
          value.address !== undefined ||
          value.dateOfBirth !== undefined ||
          value.genderCode !== undefined ||
          value.bloodTypeCode !== undefined ||
          value.nationalId !== undefined,
      ),
    'At least one editable patient field is required',
  )

export const changePatientStatusBodySchema = z.strictObject({ status: patientStatus, reason })

export const appointmentListQuerySchema = z.object({
  ...paginationFields,
  date: isoDate.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  doctorId: uuid.optional(),
  branchId: uuid.optional(),
  status: z.enum(['scheduled', 'waiting', 'in_examination', 'completed', 'cancelled', 'no_show']).optional(),
  search: z.string().trim().max(120).optional(),
})

export const createAppointmentBodySchema = z
  .strictObject({
    patientId: uuid,
    doctorId: uuid.optional(),
    branchId: uuid.optional(),
    departmentId: uuid.optional(),
    startAt: localDateTime,
    endAt: localDateTime.optional(),
    durationMinutes: z.number().int().min(5).max(480).optional(),
    appointmentType: z.string().trim().min(2).max(40).default('consultation'),
    reason: z.string().trim().max(1000).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((value) => Boolean(value.endAt || value.durationMinutes), 'Provide endAt or durationMinutes')

export const updateAppointmentBodySchema = z.strictObject({
  doctorId: uuid.nullable().optional(),
  branchId: uuid.nullable().optional(),
  departmentId: uuid.nullable().optional(),
  startAt: localDateTime.optional(),
  endAt: localDateTime.optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  appointmentType: z.string().trim().min(2).max(40).optional(),
  reason: z.string().trim().max(1000).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  version: z.number().int().min(1),
  changeReason: reason,
})

export const appointmentStatusBodySchema = z
  .strictObject({ status: appointmentStatus, reason: reason.optional() })
  .superRefine((value, ctx) => {
    if (value.status !== 'waiting' && !value.reason) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'A reason is required for this transition' })
    }
  })

export const checkInBodySchema = z.strictObject({ reason: z.string().trim().max(500).optional() })

export const encounterListQuerySchema = z.object({
  ...paginationFields,
  patientId: uuid.optional(),
  doctorId: uuid.optional(),
  status: z.enum(['draft', 'in_progress', 'signed']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
})

export const createEncounterBodySchema = z.strictObject({
  patientId: uuid,
  appointmentId: uuid.optional(),
  encounterType: z.string().trim().min(2).max(40).default('consultation'),
  reason: z.string().trim().max(1000).optional(),
  branchId: uuid.optional(),
  departmentId: uuid.optional(),
  doctorId: uuid.optional(),
})

export const updateEncounterBodySchema = z
  .strictObject({
    encounterType: z.string().trim().min(2).max(40).optional(),
    reason: z.string().trim().max(1000).nullable().optional(),
    branchId: uuid.nullable().optional(),
    departmentId: uuid.nullable().optional(),
    doctorId: uuid.nullable().optional(),
    changeReason: reason,
  })
  .refine(
    (value) =>
      Boolean(
        value.encounterType ||
          value.reason !== undefined ||
          value.branchId !== undefined ||
          value.departmentId !== undefined ||
          value.doctorId !== undefined,
      ),
    'At least one editable encounter field is required',
  )

export const signBodySchema = z.strictObject({ reason })

export const addNoteBodySchema = z.strictObject({
  noteType,
  body: z.string().trim().min(1).max(8000),
  supersedesId: uuid.optional(),
  reason,
})

export const addDiagnosisBodySchema = z.strictObject({
  code: icd10Code.optional(),
  description: z.string().trim().min(2).max(500),
  clinicalStatus: z.enum(['active', 'resolved', 'inactive']).default('active'),
  certaintyCode: certaintyCode.optional(),
  onsetDate: isoDate.optional(),
  isPrimary: z.boolean().default(false),
  supersedesId: uuid.optional(),
  reason,
})

export const prescriptionListQuerySchema = z.object({
  ...paginationFields,
  patientId: uuid.optional(),
  encounterId: uuid.optional(),
  status: z.enum(['draft', 'active', 'completed', 'discontinued', 'void']).optional(),
})

export const createPrescriptionBodySchema = z.strictObject({
  patientId: uuid,
  encounterId: uuid,
  notes: z.string().trim().max(2000).optional(),
})

export const addPrescriptionItemBodySchema = z.strictObject({
  medicationId: uuid.optional(),
  medicationName: z.string().trim().min(1).max(200),
  strength: z.string().trim().max(80).optional(),
  dose: z.string().trim().min(1).max(120),
  routeCode: z.string().trim().min(1).max(40),
  frequencyCode: z.string().trim().min(1).max(40),
  durationDays: z.number().int().min(1).max(3650).optional(),
  quantity: z.number().int().min(1).max(100_000).optional(),
  instructions: z.string().trim().max(1000).optional(),
  reason,
})

export const amendPrescriptionBodySchema = z.strictObject({
  action: z.enum(['correct', 'void', 'discontinue', 'complete']),
  notes: z.string().trim().max(2000).optional(),
  reason,
})

export const labOrderListQuerySchema = z.object({
  ...paginationFields,
  patientId: uuid.optional(),
  encounterId: uuid.optional(),
  status: z.enum(['ordered', 'in_progress', 'completed', 'cancelled']).optional(),
})

export const createLabOrderBodySchema = z.strictObject({
  patientId: uuid,
  encounterId: uuid.optional(),
  testName: z.string().trim().min(2).max(200),
  testCode: z.string().trim().max(40).optional(),
  priorityCode: z.enum(['routine', 'urgent', 'stat']).default('routine'),
  notes: z.string().trim().max(2000).optional(),
})

export const changeLabOrderStatusBodySchema = z
  .strictObject({
    status: z.enum(['in_progress', 'completed', 'cancelled']),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'cancelled' && !value.reason) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'A reason is required to cancel a lab order' })
    }
  })

export const medicationListQuerySchema = z.object({
  ...paginationFields,
  search: z.string().trim().max(120).optional(),
  active: z.enum(['all', 'active']).default('active'),
})

export const contraindicationCheckBodySchema = z
  .strictObject({
    medicationId: uuid.optional(),
    medicationName: z.string().trim().min(1).max(200).optional(),
    reason,
  })
  .refine((value) => Boolean(value.medicationId || value.medicationName), {
    message: 'A medication is required',
    path: ['medicationId'],
  })

export const labResultListQuerySchema = z.object({
  ...paginationFields,
  patientId: uuid.optional(),
  labOrderId: uuid.optional(),
  status: z.enum(['preliminary', 'verified']).optional(),
})

const labFlagCode = z.enum(['normal', 'abnormal', 'critical'])

export const createLabResultBodySchema = z.strictObject({
  patientId: uuid,
  labOrderId: uuid,
  testCode: z.string().trim().max(40).optional(),
  valueText: z.string().trim().min(1).max(500),
  unit: z.string().trim().max(40).optional(),
  referenceRange: z.string().trim().max(120).optional(),
  flagCode: labFlagCode.default('normal'),
  supersedesId: uuid.optional(),
})

export const verifyLabResultBodySchema = z.strictObject({
  reason,
})

// Shared response DTOs. These describe the exact JSON shapes returned by the
// clinical service so the OpenAPI document cannot drift from the API contract.
// Timeline entries deliberately use { kind, id, at, label } with a nullable
// timestamp; no entityId/occurredAt aliases are part of the public contract.
export const clinicalTimelineEntrySchema = z.strictObject({
  kind: z.string(),
  id: z.string(),
  at: z.string().nullable(),
  label: z.string(),
})

const nullableText = z.string().nullable()
const timestamp = z.string()
const nullableTimestamp = z.string().nullable()

export const patientSummarySchema = z.object({
  id: z.string(),
  mrn: z.string(),
  fullName: z.string(),
  phoneE164: nullableText,
  email: nullableText,
  address: nullableText,
  dateOfBirth: nullableText,
  genderCode: nullableText,
  bloodTypeCode: nullableText,
  status: z.string(),
  primaryPhysicianId: nullableText,
  registeredAt: timestamp,
  createdAt: timestamp,
})

export const patientStatusResponseSchema = z.object({ id: z.string(), status: z.string() })

export const appointmentDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  patientName: nullableText,
  mrn: nullableText,
  doctorId: nullableText,
  doctorName: nullableText,
  branchId: nullableText,
  departmentId: nullableText,
  startAt: timestamp,
  endAt: timestamp,
  durationMinutes: z.number().int(),
  status: z.string(),
  appointmentType: z.string(),
  reason: nullableText,
  notes: nullableText,
  queueNumber: nullableText,
  version: z.number().int(),
  createdAt: timestamp,
})

export const appointmentStatusEventSchema = z.object({
  id: z.string(),
  fromStatus: nullableText,
  toStatus: z.string(),
  reason: nullableText,
  at: timestamp,
})

export const appointmentDetailSchema = appointmentDtoSchema.extend({
  checkedInAt: nullableTimestamp,
  completedAt: nullableTimestamp,
  cancelledAt: nullableTimestamp,
  cancellationReason: nullableText,
  events: z.array(appointmentStatusEventSchema),
})

export const appointmentCountsSchema = z.record(z.string(), z.number().int())

export const encounterDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  appointmentId: nullableText,
  doctorId: nullableText,
  branchId: nullableText,
  departmentId: nullableText,
  encounterType: z.string(),
  reason: nullableText,
  status: z.string(),
  startedAt: timestamp,
  endedAt: nullableTimestamp,
  signedAt: nullableTimestamp,
  signedBy: nullableText,
  createdAt: timestamp,
})

export const encounterNoteSchema = z.object({
  id: z.string(),
  noteType: z.string(),
  body: z.string(),
  authoredAt: timestamp,
  signedAt: nullableTimestamp,
  supersedesId: nullableText,
  supersededById: nullableText,
})

export const encounterDiagnosisSchema = z.object({
  id: z.string(),
  codeSystem: z.string(),
  code: nullableText,
  description: z.string(),
  clinicalStatus: z.string(),
  certaintyCode: nullableText,
  onsetDate: nullableText,
  isPrimary: z.boolean(),
  recordedAt: timestamp,
  supersedesId: nullableText,
  supersededById: nullableText,
})

export const encounterDetailSchema = encounterDtoSchema.extend({
  notes: z.array(encounterNoteSchema),
  diagnoses: z.array(encounterDiagnosisSchema),
})

export const prescriptionDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  encounterId: z.string(),
  prescriberId: nullableText,
  status: z.string(),
  prescribedAt: timestamp,
  signedAt: nullableTimestamp,
  signedBy: nullableText,
  notes: nullableText,
  reason: nullableText,
  amendsPrescriptionId: nullableText,
})

export const prescriptionItemSchema = z.object({
  id: z.string(),
  medicationName: z.string(),
  strength: nullableText,
  dose: z.string(),
  routeCode: z.string(),
  frequencyCode: z.string(),
  durationDays: z.number().int().nullable(),
  quantity: z.number().int().nullable(),
  instructions: nullableText,
})

export const prescriptionDetailSchema = prescriptionDtoSchema.extend({
  items: z.array(prescriptionItemSchema),
})

export const labOrderDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  encounterId: nullableText,
  orderedBy: nullableText,
  testName: z.string(),
  testCode: nullableText,
  priorityCode: z.string(),
  status: z.string(),
  notes: nullableText,
  orderedAt: timestamp,
  completedAt: nullableTimestamp,
  cancelledAt: nullableTimestamp,
  cancellationReason: nullableText,
})

export const labOrderEventSchema = z.object({
  id: z.string(),
  fromStatus: nullableText,
  toStatus: z.string(),
  reason: nullableText,
  at: timestamp,
})

export const labOrderDetailSchema = labOrderDtoSchema.extend({
  events: z.array(labOrderEventSchema),
})

const recordDiagnosisSchema = z.object({
  id: z.string(),
  encounterId: z.string(),
  codeSystem: z.string(),
  code: nullableText,
  description: z.string(),
  clinicalStatus: z.string(),
  certaintyCode: nullableText,
  onsetDate: nullableText,
  isPrimary: z.boolean(),
  recordedAt: timestamp,
  supersededById: nullableText,
})

const recordPrescriptionSchema = z.object({
  id: z.string(),
  encounterId: z.string(),
  status: z.string(),
  prescribedAt: timestamp,
  signedAt: nullableTimestamp,
  signedBy: nullableText,
  amendsPrescriptionId: nullableText,
})

const recordLabOrderSchema = z.object({
  id: z.string(),
  encounterId: nullableText,
  testName: z.string(),
  testCode: nullableText,
  priorityCode: z.string(),
  status: z.string(),
  orderedAt: timestamp,
})

export const allergyDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  substance: z.string(),
  reaction: nullableText,
  severityCode: z.string(),
  criticalFlag: z.boolean(),
  verifiedBy: nullableText,
  verifiedAt: nullableTimestamp,
  recordedBy: nullableText,
  recordedAt: timestamp,
  supersedesId: nullableText,
  supersededById: nullableText,
  isVerified: z.boolean(),
})

export const observationDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  encounterId: nullableText,
  code: z.string(),
  value: z.string(),
  unit: nullableText,
  sourceCode: z.enum(['real', 'demo']),
  sourceLabel: z.string(),
  isDemo: z.boolean(),
  recordedBy: nullableText,
  recordedAt: timestamp,
  supersedesId: nullableText,
  supersededById: nullableText,
})

export const patientDocumentDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  fileId: z.string(),
  title: z.string(),
  categoryCode: z.string(),
  documentDate: nullableText,
  isConfidential: z.boolean(),
  scanStatus: z.string(),
  uploadStatus: z.string(),
  downloadUrl: z.null(),
  linkedBy: nullableText,
  createdAt: timestamp,
})

export const allergyListQuerySchema = z.object({ ...paginationFields })
export const observationListQuerySchema = z.object({
  ...paginationFields,
  encounterId: uuid.optional(),
  sourceCode: observationSource.optional(),
})
export const documentListQuerySchema = z.object({ ...paginationFields })

export const createAllergyBodySchema = z.strictObject({
  substance: z.string().trim().min(1).max(200),
  reaction: z.string().trim().max(1000).optional(),
  severityCode: allergySeverity,
  criticalFlag: z.boolean().default(false),
  supersedesId: uuid.optional(),
  reason,
})

export const verifyAllergyBodySchema = z.strictObject({ reason })

export const createObservationBodySchema = z.strictObject({
  patientId: uuid,
  encounterId: uuid.optional(),
  code: observationCode,
  value: z.string().trim().min(1).max(200),
  unit: z.string().trim().max(20).optional(),
  sourceCode: observationSource.default('real'),
  supersedesId: uuid.optional(),
  reason,
})

export const createDocumentBodySchema = z.strictObject({
  storageBucket: z.string().trim().min(3).max(120),
  storageKey: z.string().trim().min(3).max(512),
  mimeType: z.string().trim().min(3).max(120),
  sizeBytes: z.number().int().min(1).max(10485760),
  checksumSha256: sha256,
  categoryCode: documentCategory,
  title: z.string().trim().min(1).max(200),
  documentDate: isoDate.optional(),
  isConfidential: z.boolean().default(false),
  reason,
})

const recordAllergySchema = allergyDtoSchema.pick({
  id: true,
  substance: true,
  severityCode: true,
  criticalFlag: true,
  verifiedAt: true,
  supersededById: true,
  isVerified: true,
})

const recordObservationSchema = observationDtoSchema.pick({
  id: true,
  code: true,
  value: true,
  unit: true,
  sourceCode: true,
  isDemo: true,
  recordedAt: true,
  supersededById: true,
})

const recordDocumentSchema = patientDocumentDtoSchema.pick({
  id: true,
  title: true,
  categoryCode: true,
  documentDate: true,
  scanStatus: true,
  uploadStatus: true,
  downloadUrl: true,
})

export const patientRecordSchema = z.object({
  patient: patientSummarySchema,
  sections: z.object({
    appointments: z.array(appointmentDtoSchema).optional(),
    encounters: z.array(encounterDtoSchema).optional(),
    diagnoses: z.array(recordDiagnosisSchema).optional(),
    prescriptions: z.array(recordPrescriptionSchema).optional(),
    labOrders: z.array(recordLabOrderSchema).optional(),
    allergies: z.array(recordAllergySchema).optional(),
    observations: z.array(recordObservationSchema).optional(),
    documents: z.array(recordDocumentSchema).optional(),
  }),
  timeline: z.array(clinicalTimelineEntrySchema),
})

const listWrapper = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), page: z.number().int(), pageSize: z.number().int() })

export const patientListResponseSchema = listWrapper(patientSummarySchema).extend({ total: z.number().int() })
export const appointmentListResponseSchema = listWrapper(appointmentDtoSchema).extend({
  counts: appointmentCountsSchema,
})
export const encounterListResponseSchema = listWrapper(encounterDtoSchema)
export const prescriptionListResponseSchema = listWrapper(prescriptionDtoSchema)
export const labOrderListResponseSchema = listWrapper(labOrderDtoSchema)
export const allergyListResponseSchema = listWrapper(allergyDtoSchema)
export const observationListResponseSchema = listWrapper(observationDtoSchema)
export const documentListResponseSchema = listWrapper(patientDocumentDtoSchema)
export const timelineResponseSchema = z.array(clinicalTimelineEntrySchema)

export type PatientListQuery = z.infer<typeof patientListQuerySchema>
export type CreatePatientInput = z.infer<typeof createPatientBodySchema>
export type UpdatePatientInput = z.infer<typeof updatePatientBodySchema>
export type ChangePatientStatusInput = z.infer<typeof changePatientStatusBodySchema>
export type AppointmentListQuery = z.infer<typeof appointmentListQuerySchema>
export type CreateAppointmentInput = z.infer<typeof createAppointmentBodySchema>
export type UpdateAppointmentInput = z.infer<typeof updateAppointmentBodySchema>
export type AppointmentStatusInput = z.infer<typeof appointmentStatusBodySchema>
export type CheckInInput = z.infer<typeof checkInBodySchema>
export type EncounterListQuery = z.infer<typeof encounterListQuerySchema>
export type CreateEncounterInput = z.infer<typeof createEncounterBodySchema>
export type UpdateEncounterInput = z.infer<typeof updateEncounterBodySchema>
export type SignInput = z.infer<typeof signBodySchema>
export type AddNoteInput = z.infer<typeof addNoteBodySchema>
export type AddDiagnosisInput = z.infer<typeof addDiagnosisBodySchema>
export type PrescriptionListQuery = z.infer<typeof prescriptionListQuerySchema>
export type CreatePrescriptionInput = z.infer<typeof createPrescriptionBodySchema>
export type AddPrescriptionItemInput = z.infer<typeof addPrescriptionItemBodySchema>
export type AmendPrescriptionInput = z.infer<typeof amendPrescriptionBodySchema>
export type LabOrderListQuery = z.infer<typeof labOrderListQuerySchema>
export type CreateLabOrderInput = z.infer<typeof createLabOrderBodySchema>
export type ChangeLabOrderStatusInput = z.infer<typeof changeLabOrderStatusBodySchema>
export type AllergyListQuery = z.infer<typeof allergyListQuerySchema>
export type ObservationListQuery = z.infer<typeof observationListQuerySchema>
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>
export type CreateAllergyInput = z.infer<typeof createAllergyBodySchema>
export type VerifyAllergyInput = z.infer<typeof verifyAllergyBodySchema>
export type CreateObservationInput = z.infer<typeof createObservationBodySchema>
export type CreateDocumentInput = z.infer<typeof createDocumentBodySchema>
export type MedicationListQuery = z.infer<typeof medicationListQuerySchema>
export type ContraindicationCheckInput = z.infer<typeof contraindicationCheckBodySchema>
export type LabResultListQuery = z.infer<typeof labResultListQuerySchema>
export type CreateLabResultInput = z.infer<typeof createLabResultBodySchema>
export type VerifyLabResultInput = z.infer<typeof verifyLabResultBodySchema>
