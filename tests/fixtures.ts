import type { Me } from '../src/auth/types'
import type { Branch, ClinicSettings } from '../src/lib/clinicApi'
import type {
  ClinicalAppointment,
  ClinicalEncounter,
  ClinicalLabOrder,
  ClinicalPatient,
  ClinicalPrescription,
  PatientRecord,
} from '../src/lib/clinicalApi'
import type { ClinicalTimelineEntry } from '../src/schemas/clinical'

export const patientId = '11111111-1111-4111-8111-111111111111'
export const otherPatientId = '61111111-1111-4111-8111-111111111111'
export const oldSignedEncounterId = '22222222-2222-4222-8222-222222222222'
export const activeEncounterId = '33333333-3333-4333-8333-333333333333'
export const otherPatientEncounterId = '44444444-4444-4444-8444-444444444444'
export const appointmentId = '55555555-5555-4555-8555-555555555555'
export const prescriptionId = '66666666-6666-4666-8666-666666666666'
export const labOrderId = '77777777-7777-4777-8777-777777777777'

export function meWith(permissions: string[], fullName = 'سارة_tests'): Me {
  return {
    scope: 'tenant_staff',
    user: { id: 'user-1', fullName },
    memberships: [{ tenantId: 'tenant-1', roleName: 'doctor', branchId: 'branch-main' }],
    activeTenantId: 'tenant-1',
    mfa: { enabled: true, verifiedInSession: true, enrollmentRequired: false },
    permissions: { platformPermissions: [], tenantPermissions: permissions },
  }
}

export const patient: ClinicalPatient = {
  id: patientId,
  mrn: 'MRN-000123',
  fullName: 'مريض اختبار',
  phoneE164: '+966500000123',
  email: null,
  address: null,
  dateOfBirth: '1990-01-01',
  genderCode: 'male',
  bloodTypeCode: null,
  status: 'active',
  primaryPhysicianId: null,
  registeredAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
}

export const otherPatient: ClinicalPatient = {
  ...patient,
  id: otherPatientId,
  mrn: 'MRN-000999',
  fullName: 'مريض آخر',
}

// Exact backend timeline shape: { kind, id, at, label }.
export const timeline: ClinicalTimelineEntry[] = [
  { kind: 'appointment', id: appointmentId, at: '2026-01-01T09:00:00.000Z', label: 'scheduled' },
  { kind: 'note', id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', at: '2026-01-02T10:00:00.000Z', label: 'examination' },
  { kind: 'diagnosis', id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', at: '2026-01-02T10:30:00.000Z', label: 'J10' },
  { kind: 'prescription', id: prescriptionId, at: '2026-01-02T11:00:00.000Z', label: 'draft' },
  { kind: 'lab_order', id: labOrderId, at: '2026-01-02T12:00:00.000Z', label: 'ordered' },
]

export const signedEncounter: ClinicalEncounter = {
  id: oldSignedEncounterId,
  patientId,
  appointmentId: null,
  doctorId: null,
  branchId: null,
  departmentId: null,
  encounterType: 'consultation',
  reason: null,
  status: 'signed',
  startedAt: '2026-01-01T10:00:00.000Z',
  endedAt: '2026-01-01T11:00:00.000Z',
  signedAt: '2026-01-01T11:05:00.000Z',
  signedBy: 'user-1',
  createdAt: '2026-01-01T10:00:00.000Z',
}

export const activeEncounter: ClinicalEncounter = {
  ...signedEncounter,
  id: activeEncounterId,
  status: 'in_progress',
  startedAt: '2026-02-01T10:00:00.000Z',
  endedAt: null,
  signedAt: null,
  signedBy: null,
  createdAt: '2026-02-01T10:00:00.000Z',
}

export const foreignEncounter: ClinicalEncounter = {
  ...activeEncounter,
  id: otherPatientEncounterId,
  patientId: otherPatientId,
}

export function makeRecord(overrides: Partial<PatientRecord> = {}): PatientRecord {
  return {
    patient,
    timeline,
    sections: {
      appointments: [],
      encounters: [activeEncounter, signedEncounter],
      diagnoses: [],
      prescriptions: [],
      labOrders: [],
    },
    ...overrides,
  }
}

export const appointment: ClinicalAppointment = {
  id: appointmentId,
  patientId,
  patientName: patient.fullName,
  mrn: patient.mrn,
  doctorId: 'doctor-1',
  doctorName: 'د. اختبار',
  branchId: 'branch-main',
  departmentId: null,
  startAt: '2026-02-14T09:00:00.000Z',
  endAt: '2026-02-14T09:30:00.000Z',
  durationMinutes: 30,
  status: 'scheduled',
  appointmentType: 'consultation',
  reason: 'متابعة',
  notes: null,
  queueNumber: 4,
  version: 1,
  createdAt: '2026-02-14T08:00:00.000Z',
}

export const prescription: ClinicalPrescription = {
  id: prescriptionId,
  patientId,
  encounterId: activeEncounterId,
  prescriberId: 'doctor-1',
  status: 'draft',
  prescribedAt: '2026-02-01T11:00:00.000Z',
  signedAt: null,
  signedBy: null,
  notes: null,
  reason: null,
  amendsPrescriptionId: null,
}

export const labOrder: ClinicalLabOrder = {
  id: labOrderId,
  patientId,
  encounterId: activeEncounterId,
  orderedBy: 'doctor-1',
  testName: 'صورة دم كاملة',
  testCode: 'CBC',
  priorityCode: 'routine',
  status: 'ordered',
  notes: null,
  orderedAt: '2026-02-01T12:00:00.000Z',
  completedAt: null,
  cancelledAt: null,
  cancellationReason: null,
}

export const settings: ClinicSettings = {
  profile: {
    id: 'tenant-1',
    displayName: 'عيادة الحقيقة',
    slug: 'real-clinic',
    status: 'active',
    timezone: 'Asia/Riyadh',
    currencyCode: 'SAR',
    countryCode: 'SA',
  },
  contact: null,
  workingHours: [],
  preferences: null,
  branding: { logoUrl: null, brandColor: null },
}

export const branches: Branch[] = [
  {
    id: 'branch-main',
    name: 'الفرع الحقيقي',
    code: 'REAL-1',
    address: null,
    phone: null,
    isMain: true,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

export const page = { items: [] as unknown[], total: 0, page: 1, pageSize: 10 }
