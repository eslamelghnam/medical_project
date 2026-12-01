import { clinicalTimelineSchema, type ClinicalTimelineEntry } from '../schemas/clinical'
import { ApiError, apiRequest } from './authApi'

export type { ClinicalTimelineEntry }

export type ClinicalPatient = {
  id: string
  mrn: string
  fullName: string
  phoneE164: string | null
  email: string | null
  address: string | null
  dateOfBirth: string | null
  genderCode: string | null
  bloodTypeCode: string | null
  status: 'active' | 'inactive' | string
  primaryPhysicianId: string | null
  registeredAt: string
  createdAt: string
}

export type ClinicalAppointment = {
  id: string
  patientId: string
  patientName: string | null
  mrn: string | null
  doctorId: string | null
  doctorName: string | null
  branchId: string | null
  departmentId: string | null
  startAt: string
  endAt: string
  durationMinutes: number
  status: 'scheduled' | 'waiting' | 'in_examination' | 'completed' | 'cancelled' | 'no_show'
  appointmentType: string
  reason: string | null
  notes: string | null
  queueNumber: number | null
  version: number
  createdAt: string
  events?: ClinicalEvent[]
  checkedInAt?: string | null
  cancellationReason?: string | null
}

export type ClinicalEvent = {
  id?: string
  eventId?: string
  fromStatus: string | null
  toStatus: string
  reason: string | null
  at?: string
  createdAt?: string
  actorId?: string
}

export type ClinicalEncounter = {
  id: string
  patientId: string
  appointmentId: string | null
  doctorId: string | null
  branchId: string | null
  departmentId: string | null
  encounterType: string
  reason: string | null
  status: 'draft' | 'in_progress' | 'signed'
  startedAt: string
  endedAt: string | null
  signedAt: string | null
  signedBy: string | null
  createdAt: string
  notes?: ClinicalNote[]
  diagnoses?: ClinicalDiagnosis[]
}

export type ClinicalNote = {
  id: string
  noteType: string
  body: string
  authoredAt: string
  signedAt: string | null
  supersedesId: string | null
  supersededById: string | null
}

export type ClinicalDiagnosis = {
  id: string
  encounterId?: string
  codeSystem?: string | null
  code: string | null
  description: string
  clinicalStatus?: string
  certaintyCode?: string | null
  onsetDate?: string | null
  isPrimary: boolean
  recordedAt?: string
  supersedesId?: string | null
  supersededById: string | null
}

export type ClinicalPrescription = {
  id: string
  patientId: string
  encounterId: string
  prescriberId: string | null
  status: 'draft' | 'active' | 'completed' | 'discontinued' | 'void'
  prescribedAt: string
  signedAt: string | null
  signedBy: string | null
  notes: string | null
  reason: string | null
  amendsPrescriptionId: string | null
  items?: ClinicalPrescriptionItem[]
}

export type ClinicalPrescriptionItem = {
  id?: string
  itemId?: string
  medicationName: string
  strength: string | null
  dose: string
  routeCode: string
  frequencyCode: string
  durationDays: number | null
  quantity: number | null
  instructions: string | null
}

export type ClinicalLabOrder = {
  id: string
  patientId: string
  encounterId: string | null
  orderedBy: string | null
  testName: string
  testCode: string | null
  priorityCode: string
  status: 'ordered' | 'in_progress' | 'completed' | 'cancelled'
  notes: string | null
  orderedAt: string
  completedAt: string | null
  cancelledAt: string | null
  cancellationReason: string | null
  events?: ClinicalEvent[]
}

export type ClinicalAllergy = {
  id: string
  patientId: string
  substance: string
  reaction: string | null
  severityCode: 'mild' | 'moderate' | 'severe' | string
  criticalFlag: boolean
  verifiedBy: string | null
  verifiedAt: string | null
  recordedBy: string | null
  recordedAt: string
  supersedesId: string | null
  supersededById: string | null
  isVerified: boolean
}

export type ClinicalAllergySummary = Pick<
  ClinicalAllergy,
  'id' | 'substance' | 'severityCode' | 'criticalFlag' | 'verifiedAt' | 'supersededById' | 'isVerified'
>

export type ClinicalObservation = {
  id: string
  patientId: string
  encounterId: string | null
  code: string
  value: string
  unit: string | null
  sourceCode: 'real' | 'demo'
  sourceLabel: string
  isDemo: boolean
  recordedBy: string | null
  recordedAt: string
  supersedesId: string | null
  supersededById: string | null
}

export type ClinicalObservationSummary = Pick<
  ClinicalObservation,
  'id' | 'code' | 'value' | 'unit' | 'sourceCode' | 'isDemo' | 'recordedAt' | 'supersededById'
>

export type ClinicalDocument = {
  id: string
  patientId: string
  fileId: string
  title: string
  categoryCode: string
  documentDate: string | null
  isConfidential: boolean
  scanStatus: string
  uploadStatus: string
  // No private storage provider is configured; the server never synthesizes a URL.
  downloadUrl: null
  linkedBy: string | null
  createdAt: string
}

export type ClinicalDocumentSummary = Pick<
  ClinicalDocument,
  'id' | 'title' | 'categoryCode' | 'documentDate' | 'scanStatus' | 'uploadStatus' | 'downloadUrl'
>

export type ClinicalMedication = {
  id: string
  code: string
  displayName: string
  genericName: string
  strength: string | null
  formCode: string | null
  isActive: boolean
}

export type ContraindicationCheck = {
  checkId: string
  medicationId: string | null
  medicationName: string
  resultCode: 'clear' | 'conflict' | 'unknown'
  detailCode: string
  reason: string
  checkedAt: string
}

export type ClinicalLabResult = {
  id: string
  patientId: string
  labOrderId: string
  testCode: string | null
  valueText: string
  unit: string | null
  referenceRange: string | null
  flagCode: 'normal' | 'abnormal' | 'critical'
  status: 'preliminary' | 'verified'
  recordedBy: string | null
  recordedAt: string
  verifiedBy: string | null
  verifiedAt: string | null
  supersedesId: string | null
  createdAt: string
}

export type PatientRecord = {
  patient: ClinicalPatient
  timeline: ClinicalTimelineEntry[]
  sections: {
    appointments?: ClinicalAppointment[]
    encounters?: ClinicalEncounter[]
    diagnoses?: ClinicalDiagnosis[]
    prescriptions?: ClinicalPrescription[]
    labOrders?: ClinicalLabOrder[]
    allergies?: ClinicalAllergySummary[]
    observations?: ClinicalObservationSummary[]
    documents?: ClinicalDocumentSummary[]
  }
}

export function observationSourceLabel(sourceCode: ClinicalObservation['sourceCode']): string {
  return sourceCode === 'demo' ? 'قيمة عرض تجريبي' : 'قياس حقيقي مسجّل'
}

export type ClinicalList<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  counts?: Record<string, number>
}

type Query = Record<string, string | number | boolean | null | undefined>

function toQuery(input: Query = {}): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

function invalidTimelineResponse(): ApiError {
  // Never echo the payload back: it may contain patient data.
  return new ApiError({
    status: 502,
    code: 'INVALID_TIMELINE_RESPONSE',
    message: 'استجابة الخط الزمني غير صالحة. يُرجى إعادة المحاولة.',
  })
}

function parseTimeline(value: unknown): ClinicalTimelineEntry[] {
  const parsed = clinicalTimelineSchema.safeParse(value)
  if (!parsed.success) throw invalidTimelineResponse()
  return parsed.data
}

export type CreatePatientInput = {
  fullName: string
  phoneE164?: string
  email?: string
  nationalId?: string
  dateOfBirth?: string
  genderCode?: string
  bloodTypeCode?: string
  address?: string
  reason?: string
}

export type CreateAppointmentInput = {
  patientId: string
  doctorId?: string
  branchId?: string
  departmentId?: string
  startAt: string
  endAt?: string
  durationMinutes?: number
  appointmentType?: string
  reason?: string
  notes?: string
}

export type CreateEncounterInput = {
  patientId: string
  appointmentId?: string
  doctorId?: string
  branchId?: string
  departmentId?: string
  encounterType?: string
  reason?: string
}

export type CreatePrescriptionInput = { patientId: string; encounterId: string; notes?: string }
export type CreateLabOrderInput = {
  patientId: string
  encounterId?: string
  testName: string
  testCode?: string
  priorityCode?: string
  notes?: string
}

export type CreateAllergyInput = {
  substance: string
  reaction?: string
  severityCode: 'mild' | 'moderate' | 'severe'
  criticalFlag?: boolean
  supersedesId?: string
  reason: string
}

export type CreateObservationInput = {
  patientId: string
  encounterId?: string
  code: string
  value: string
  unit?: string
  sourceCode: 'real' | 'demo'
  supersedesId?: string
  reason: string
}

export type CreateLabResultInput = {
  patientId: string
  labOrderId: string
  valueText: string
  testCode?: string
  unit?: string
  referenceRange?: string
  flagCode?: 'normal' | 'abnormal' | 'critical'
  supersedesId?: string
}

export type CreateDocumentInput = {
  storageBucket: string
  storageKey: string
  mimeType: string
  sizeBytes: number
  checksumSha256: string
  categoryCode: 'lab_report' | 'imaging' | 'referral' | 'discharge_summary' | 'consent' | 'other'
  title: string
  documentDate?: string
  isConfidential?: boolean
  reason: string
}

export const clinicalApi = {
  listPatients(query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalPatient>>(`/tenant/patients${toQuery(query)}`)
  },
  createPatient(input: CreatePatientInput) {
    return apiRequest<ClinicalPatient>('/tenant/patients', { method: 'POST', body: input })
  },
  getPatient(id: string) {
    return apiRequest<ClinicalPatient>(`/tenant/patients/${encodeURIComponent(id)}`)
  },
  updatePatient(id: string, input: Partial<CreatePatientInput> & { reason?: string }) {
    return apiRequest<ClinicalPatient>(`/tenant/patients/${encodeURIComponent(id)}`, { method: 'PATCH', body: input })
  },
  async getPatientRecord(id: string): Promise<PatientRecord> {
    const result = await apiRequest<Omit<PatientRecord, 'timeline'> & { timeline: unknown }>(
      `/tenant/patients/${encodeURIComponent(id)}/record`,
    )
    if (!result || typeof result !== 'object') throw invalidTimelineResponse()
    return { ...result, timeline: parseTimeline(result.timeline) }
  },
  async getPatientTimeline(id: string): Promise<ClinicalTimelineEntry[]> {
    return parseTimeline(await apiRequest<unknown>(`/tenant/patients/${encodeURIComponent(id)}/timeline`))
  },

  listAppointments(query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalAppointment>>(`/tenant/appointments${toQuery(query)}`)
  },
  createAppointment(input: CreateAppointmentInput) {
    return apiRequest<ClinicalAppointment>('/tenant/appointments', { method: 'POST', body: input })
  },
  getAppointment(id: string) {
    return apiRequest<ClinicalAppointment>(`/tenant/appointments/${encodeURIComponent(id)}`)
  },
  updateAppointment(id: string, input: Record<string, unknown>) {
    return apiRequest<ClinicalAppointment>(`/tenant/appointments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    })
  },
  changeAppointmentStatus(id: string, status: string, reason?: string) {
    return apiRequest<ClinicalAppointment>(`/tenant/appointments/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      body: { status, ...(reason ? { reason } : {}) },
    })
  },
  checkInAppointment(id: string, reason?: string) {
    return apiRequest<ClinicalAppointment>(`/tenant/appointments/${encodeURIComponent(id)}/check-in`, {
      method: 'POST',
      body: reason ? { reason } : {},
    })
  },
  listAppointmentEvents(id: string) {
    return apiRequest<ClinicalEvent[]>(`/tenant/appointments/${encodeURIComponent(id)}/events`)
  },

  listEncounters(query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalEncounter>>(`/tenant/encounters${toQuery(query)}`)
  },
  createEncounter(input: CreateEncounterInput) {
    return apiRequest<ClinicalEncounter>('/tenant/encounters', { method: 'POST', body: input })
  },
  getEncounter(id: string) {
    return apiRequest<ClinicalEncounter>(`/tenant/encounters/${encodeURIComponent(id)}`)
  },
  addNote(id: string, input: { noteType: string; body: string; supersedesId?: string; reason?: string }) {
    return apiRequest<ClinicalEncounter>(`/tenant/encounters/${encodeURIComponent(id)}/notes`, {
      method: 'POST',
      body: input,
    })
  },
  addDiagnosis(
    id: string,
    input: { code?: string; description: string; isPrimary?: boolean; supersedesId?: string; reason?: string },
  ) {
    return apiRequest<ClinicalEncounter>(`/tenant/encounters/${encodeURIComponent(id)}/diagnoses`, {
      method: 'POST',
      body: input,
    })
  },
  signEncounter(id: string, reason?: string) {
    return apiRequest<ClinicalEncounter>(`/tenant/encounters/${encodeURIComponent(id)}/sign`, {
      method: 'POST',
      body: reason ? { reason } : {},
    })
  },

  listMedications(query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalMedication>>(`/tenant/medications${toQuery(query)}`)
  },
  listPrescriptions(query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalPrescription>>(`/tenant/prescriptions${toQuery(query)}`)
  },
  createPrescription(input: CreatePrescriptionInput) {
    return apiRequest<ClinicalPrescription>('/tenant/prescriptions', { method: 'POST', body: input })
  },
  getPrescription(id: string) {
    return apiRequest<ClinicalPrescription>(`/tenant/prescriptions/${encodeURIComponent(id)}`)
  },
  addPrescriptionItem(
    id: string,
    input: {
      medicationId?: string | null
      medicationName: string
      dose: string
      routeCode: string
      frequencyCode: string
      strength?: string | null
      durationDays?: number | null
      quantity?: number | null
      instructions?: string | null
      reason?: string
    },
  ) {
    return apiRequest<ClinicalPrescription>(`/tenant/prescriptions/${encodeURIComponent(id)}/items`, {
      method: 'POST',
      body: input,
    })
  },
  checkContraindication(
    id: string,
    input: { medicationId?: string; medicationName?: string; reason: string },
  ) {
    return apiRequest<ContraindicationCheck>(`/tenant/prescriptions/${encodeURIComponent(id)}/contraindication-checks`, {
      method: 'POST',
      body: input,
    })
  },
  listContraindicationChecks(id: string) {
    return apiRequest<{ items: ContraindicationCheck[] }>(
      `/tenant/prescriptions/${encodeURIComponent(id)}/contraindication-checks`,
    )
  },
  signPrescription(id: string, reason?: string) {
    return apiRequest<ClinicalPrescription>(`/tenant/prescriptions/${encodeURIComponent(id)}/sign`, {
      method: 'POST',
      body: reason ? { reason } : {},
    })
  },
  amendPrescription(
    id: string,
    input: { action: 'correct' | 'void' | 'complete' | 'discontinue'; reason: string; notes?: string },
  ) {
    return apiRequest<ClinicalPrescription>(`/tenant/prescriptions/${encodeURIComponent(id)}/amend`, {
      method: 'POST',
      body: input,
    })
  },

  listLabOrders(query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalLabOrder>>(`/tenant/lab-orders${toQuery(query)}`)
  },
  createLabOrder(input: CreateLabOrderInput) {
    return apiRequest<ClinicalLabOrder>('/tenant/lab-orders', { method: 'POST', body: input })
  },
  getLabOrder(id: string) {
    return apiRequest<ClinicalLabOrder>(`/tenant/lab-orders/${encodeURIComponent(id)}`)
  },
  changeLabOrderStatus(id: string, status: string, reason?: string) {
    return apiRequest<ClinicalLabOrder>(`/tenant/lab-orders/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      body: { status, reason },
    })
  },
  listLabResults(query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalLabResult>>(`/tenant/lab-results${toQuery(query)}`)
  },
  createLabResult(input: CreateLabResultInput) {
    return apiRequest<ClinicalLabResult>('/tenant/lab-results', { method: 'POST', body: input })
  },
  verifyLabResult(id: string, reason: string) {
    return apiRequest<ClinicalLabResult>(`/tenant/lab-results/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: { reason },
    })
  },

  listAllergies(patientId: string, query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalAllergy>>(
      `/tenant/patients/${encodeURIComponent(patientId)}/allergies${toQuery(query)}`,
    )
  },
  createAllergy(patientId: string, input: CreateAllergyInput) {
    return apiRequest<ClinicalAllergy>(`/tenant/patients/${encodeURIComponent(patientId)}/allergies`, {
      method: 'POST',
      body: input,
    })
  },
  verifyAllergy(id: string, input: { reason: string }) {
    return apiRequest<ClinicalAllergy>(`/tenant/allergies/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: input,
    })
  },

  listObservations(patientId: string, query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalObservation>>(
      `/tenant/patients/${encodeURIComponent(patientId)}/observations${toQuery(query)}`,
    )
  },
  createObservation(input: CreateObservationInput) {
    return apiRequest<ClinicalObservation>('/tenant/observations', { method: 'POST', body: input })
  },

  listDocuments(patientId: string, query: Query = {}) {
    return apiRequest<ClinicalList<ClinicalDocument>>(
      `/tenant/patients/${encodeURIComponent(patientId)}/documents${toQuery(query)}`,
    )
  },
  createDocument(patientId: string, input: CreateDocumentInput) {
    return apiRequest<ClinicalDocument>(`/tenant/patients/${encodeURIComponent(patientId)}/documents`, {
      method: 'POST',
      body: input,
    })
  },
}
