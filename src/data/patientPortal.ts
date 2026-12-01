import { portalApi, type PortalBilling } from '../lib/portalApi'
import type {
  PortalInstruction as ApiInstruction,
  PortalLab as ApiLab,
  PortalMessage as ApiMessage,
  PortalSummary,
} from '../lib/portalApi'
import type { Patient } from './patients'

export type PortalRole = 'patient'

/** The browser only knows which server-authorized patient view it requested. */
export type PortalSession = {
  role: PortalRole
  patientId: string
}

export type PrescriptionStatus = 'active' | 'completed' | 'discontinued'

export type PortalPrescription = {
  id: string
  name: string
  dosage: string
  frequency: string
  duration: string
  prescribedAt: string
  physician: string
  status: PrescriptionStatus
  statusLabel: string
  approved: boolean
}

export type LabStatus = 'normal' | 'abnormal' | 'critical' | 'pending'

export type PortalLabResult = {
  id: string
  name: string
  date: string
  result: string
  status: string
  statusKey: LabStatus
  report: string
  unit: string
  referenceRange: string
}

export type PortalInstruction = {
  id: string
  title: string
  physician: string
  date: string
  text: string
  approved: boolean
  signature: string
  protocol?: string
}

export type PortalAppointment = {
  dateLabel: string
  timeLabel: string
  clinicLabel: string
  raw: string
}

export type PortalMessageRecord = {
  id: string
  subject: string
  body: string
  sender: string
  sentAt: string
  fromPatient: boolean
}

export type PortalData = {
  patient: Patient
  session: PortalSession
  maskedPhone: string
  lastUpdated: string
  verification: {
    approvedByPhysician: boolean
    physician: string
    status: string
  }
  instructions: PortalInstruction[]
  prescriptions: PortalPrescription[]
  labs: PortalLabResult[]
  messages: PortalMessageRecord[]
  appointment: PortalAppointment | null
  hasBillingRecords: false
  billingMessage: string
}

const instructionTitles: Record<string, string> = {
  plan: 'الخطة العلاجية الموثقة',
  assessment: 'تقييم الطبيب المعالج',
  note: 'ملاحظة سريرية موثقة',
  correction: 'تصحيح توثيقي',
}

const labLabels: Record<ApiLab['flagCode'], string> = {
  normal: 'طبيعي',
  abnormal: 'غير طبيعي',
  critical: 'حرج',
}

const prescriptionStatusLabels: Record<PrescriptionStatus, string> = {
  active: 'فعالة',
  completed: 'مكتملة',
  discontinued: 'موقوفة',
}

export function createPortalSession(patientId: string): PortalSession {
  return { role: 'patient', patientId }
}

function formatDate(value: string | null): string {
  if (!value) return 'غير مسجل'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'غير مسجل'
  return date.toLocaleDateString('ar', { year: 'numeric', month: 'short', day: 'numeric' })
}

function buildPatient(summary: PortalSummary, instructions: ApiInstruction[]): Patient {
  const fullName = summary.patient.fullName || 'المريض'
  const visits = instructions.map((instruction) => ({
    id: instruction.id,
    date: formatDate(instruction.visitAt ?? instruction.signedAt),
    physician: 'الطبيب المعالج',
    specialty: 'غير محدد',
    clinic: 'العيادة غير محددة',
    reason: instructionTitles[instruction.noteType] ?? 'توجيه طبي موثق',
    diagnosis: 'غير محدد في هذه الواجهة',
    status: 'مكتمل' as const,
    complaint: 'غير محدد في هذه الواجهة',
    symptoms: 'غير محدد في هذه الواجهة',
    vitals: {
      bloodPressure: 'غير مسجل',
      heartRate: 'غير مسجل',
      temperature: 'غير مسجل',
      weight: 'غير مسجل',
      height: 'غير مسجل',
    },
    treatment: instruction.body,
    notes: instruction.body,
  }))

  return {
    mrn: summary.patient.mrn,
    name: fullName,
    displayName: fullName,
    age: 0,
    gender: 'غير مسجل في البوابة',
    dateOfBirth: 'غير مسجل في البوابة',
    phone: 'غير متاح للبوابة',
    email: 'غير متاح للبوابة',
    nationality: 'غير مسجل في البوابة',
    nationalId: 'غير مسجل في البوابة',
    address: 'غير مسجل في البوابة',
    bloodType: 'غير مسجل في البوابة',
    physician: 'الطبيب المعالج',
    registrationDate: formatDate(summary.patient.registeredAt),
    tableRegistrationDate: formatDate(summary.patient.registeredAt),
    status: 'ملف بوابة آمن',
    avatar: fullName.trim().charAt(0) || 'م',
    avatarClass: 'bg-blue-100 text-slate-900',
    nextAppointment: 'لا توجد مواعيد مجدولة في البوابة',
    appointmentTone: 'muted',
    visitsCount: summary.signedVisitCount,
    lastVisit: visits[0]?.date ?? 'لا توجد زيارات موثقة',
    chronicConditions: [],
    allergies: [],
    alerts: [],
    visits,
    medications: [],
    labs: [],
    diagnoses: [],
    documents: [],
  }
}

/**
 * Builds view models only from server responses. Every request below is
 * authorised by the server for the current portal session and patient id.
 */
export async function loadPortalData(patientId: string): Promise<PortalData> {
  const [summary, instructionData, prescriptionData, labData, messageData, billing] = await Promise.all([
    portalApi.summary(patientId),
    portalApi.instructions(patientId),
    portalApi.prescriptions(patientId),
    portalApi.labs(patientId),
    portalApi.messages(patientId),
    portalApi.billing(patientId),
  ])

  if (summary.patient.patientId !== patientId) {
    throw new Error('الخادم أعاد بيانات مريض غير المطلوب.')
  }

  const instructions: PortalInstruction[] = instructionData.items.map((item) => ({
    id: item.id,
    title: instructionTitles[item.noteType] ?? 'توجيه طبي موثق',
    physician: 'الطبيب المعالج',
    date: formatDate(item.signedAt ?? item.visitAt),
    text: item.body,
    approved: Boolean(item.signedAt),
    signature: item.signedAt ? 'توقيع زيارة موثقة' : 'التوقيع غير متاح',
  }))

  const prescriptions: PortalPrescription[] = prescriptionData.items.flatMap((prescription) =>
    prescription.items.map((item, index) => ({
      id: `${prescription.id}:${index + 1}`,
      name: item.medicationName,
      dosage: [item.dose, item.strength].filter(Boolean).join(' — '),
      frequency: [item.routeCode, item.frequencyCode].filter(Boolean).join(' / '),
      duration: item.durationDays ? `${item.durationDays} يوم` : 'غير محدد',
      prescribedAt: formatDate(prescription.signedAt ?? prescription.prescribedAt),
      physician: 'الطبيب المعالج',
      status: prescription.status,
      statusLabel: prescriptionStatusLabels[prescription.status],
      approved: Boolean(prescription.signedAt),
    })),
  )

  const labs: PortalLabResult[] = labData.items.map((item) => ({
    id: item.id,
    name: item.testName,
    date: formatDate(item.verifiedAt),
    result: item.valueText,
    status: labLabels[item.flagCode],
    statusKey: item.flagCode,
    report: `نتيجة موثقة${item.testCode ? ` — رمز الفحص: ${item.testCode}` : ''}`,
    unit: item.unit ?? 'غير مسجل',
    referenceRange: item.referenceRange ?? 'غير مسجل',
  }))

  const messages: PortalMessageRecord[] = messageData.items.map((item: ApiMessage) => ({
    id: item.id,
    subject: item.subject ?? 'رسالة إلى الطبيب المعالج',
    body: item.body,
    sender: item.senderRole === 'patient' ? 'أنت' : 'العيادة',
    sentAt: formatDate(item.sentAt),
    fromPatient: item.senderRole === 'patient',
  }))

  const dates = [
    ...instructionData.items.map((item) => item.signedAt),
    ...labData.items.map((item) => item.verifiedAt),
    ...messageData.items.map((item) => item.sentAt),
  ].filter((value): value is string => Boolean(value))

  return {
    patient: buildPatient(summary, instructionData.items),
    session: createPortalSession(patientId),
    maskedPhone: 'غير متاح للبوابة',
    lastUpdated: dates.length ? formatDate(dates.sort().at(-1) ?? null) : formatDate(null),
    verification: {
      approvedByPhysician: instructions.length > 0,
      physician: instructions.length ? 'الطبيب المعالج' : 'غير محدد',
      status: instructions.length ? 'تعليمات صادرة من زيارة موقعة' : 'لم يتم العثور على تعليمات موقعة',
    },
    instructions,
    prescriptions,
    labs,
    messages,
    appointment: null,
    hasBillingRecords: false,
    billingMessage: (billing as PortalBilling).message,
  }
}
