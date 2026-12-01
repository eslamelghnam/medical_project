import { z } from 'zod'

// Client-side mirrors of the Phase 6 request schemas. The server remains the
// authority; these schemas only give immediate, localised form feedback.
const arabicReason = z.string().trim().min(8, 'سبب العملية مطلوب (8 أحرف على الأقل)').max(500)
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, 'استخدم التاريخ والوقت بصيغة YYYY-MM-DDTHH:mm')

export const createPatientFormSchema = z.object({
  fullName: z.string().trim().min(2, 'الاسم مطلوب').max(200),
  phoneE164: z
    .string()
    .trim()
    .regex(/^\+[1-9][0-9]{7,14}$/, 'أدخل رقمًا دوليًا صحيحًا يبدأ بـ +')
    .optional()
    .or(z.literal('')),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ غير صالح').optional().or(z.literal('')),
  genderCode: z.enum(['male', 'female', 'other', 'unknown']).optional().or(z.literal('')),
  nationalId: z.string().trim().min(4).max(64).optional().or(z.literal('')),
  reason: arabicReason,
})

export const createAppointmentFormSchema = z
  .object({
    patientId: z.string().uuid('اختر مريضًا صالحًا'),
    startAt: localDateTime,
    durationMinutes: z.coerce.number().int().min(5).max(480),
    reason: z.string().trim().max(1000).optional(),
  })
  .refine((value) => value.startAt.length > 0, { path: ['startAt'], message: 'وقت الموعد مطلوب' })

/** Exact server contract for `/tenant/patients/:id/timeline` and `record.timeline`. */
export const clinicalTimelineEntrySchema = z
  .object({
    kind: z.string(),
    id: z.string(),
    at: z.string().nullable(),
    label: z.string(),
  })
  .strict()

export const clinicalTimelineSchema = z.array(clinicalTimelineEntrySchema)

export type ClinicalTimelineEntry = z.infer<typeof clinicalTimelineEntrySchema>

export const signFormSchema = z.object({ reason: arabicReason })

export const noteFormSchema = z.object({
  noteType: z.enum(['chief_complaint', 'history', 'examination', 'assessment', 'plan', 'note', 'correction']),
  body: z.string().trim().min(1, 'نص الملاحظة مطلوب').max(8000),
  reason: arabicReason,
})

export const diagnosisFormSchema = z.object({
  code: z
    .string()
    .regex(/^[A-TV-Z][0-9][0-9AB](\.[0-9A-Z]{1,4})?$/, 'رمز ICD-10 غير صالح')
    .optional()
    .or(z.literal('')),
  description: z.string().trim().min(2, 'وصف التشخيص مطلوب').max(500),
  isPrimary: z.boolean(),
  reason: arabicReason,
})

export const prescriptionItemFormSchema = z.object({
  medicationId: z.string().uuid().optional().or(z.literal('')),
  medicationName: z.string().trim().min(1, 'اسم الدواء مطلوب').max(200),
  dose: z.string().trim().min(1, 'الجرعة مطلوبة').max(120),
  routeCode: z.string().trim().min(1, 'طريقة الإعطاء مطلوبة').max(40),
  frequencyCode: z.string().trim().min(1, 'التكرار مطلوب').max(40),
  durationDays: z.coerce.number().int().min(1).max(3650).optional(),
  reason: arabicReason,
})

export const amendPrescriptionFormSchema = z.object({
  action: z.enum(['correct', 'void', 'discontinue', 'complete']),
  reason: arabicReason,
})

export const labOrderFormSchema = z.object({
  testName: z.string().trim().min(2, 'اسم الفحص مطلوب').max(200),
  priorityCode: z.enum(['routine', 'urgent', 'stat']),
  reason: arabicReason,
})

export const labStatusFormSchema = z.object({
  status: z.enum(['in_progress', 'completed', 'cancelled']),
  reason: z.string().trim().min(8, 'سبب تغيير الحالة مطلوب').max(500),
})

export const contraindicationCheckFormSchema = z.object({
  medicationId: z.string().uuid('اختر دواءً من الكتالوج'),
  reason: arabicReason,
})

export const labResultFormSchema = z.object({
  patientId: z.string().uuid('المريض غير محدد'),
  labOrderId: z.string().uuid('طلب التحليل غير محدد'),
  valueText: z.string().trim().min(1, 'قيمة النتيجة مطلوبة').max(500),
  testCode: z.string().trim().max(40).optional().or(z.literal('')),
  unit: z.string().trim().max(40).optional().or(z.literal('')),
  referenceRange: z.string().trim().max(120).optional().or(z.literal('')),
  flagCode: z.enum(['normal', 'abnormal', 'critical']),
  supersedesId: z.string().uuid().optional().or(z.literal('')),
})

export const verifyLabResultFormSchema = z.object({
  reason: arabicReason,
})

export const allergyFormSchema = z.object({
  substance: z.string().trim().min(1, 'اسم المادة مطلوب').max(200),
  reaction: z.string().trim().max(1000).optional().or(z.literal('')),
  severityCode: z.enum(['mild', 'moderate', 'severe']),
  criticalFlag: z.boolean(),
  supersedesId: z.string().uuid().optional().or(z.literal('')),
  reason: arabicReason,
})

export const observationFormSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,39}$/, 'رمز القياس غير صالح'),
  value: z.string().trim().min(1, 'قيمة القياس مطلوبة').max(200),
  unit: z.string().trim().max(20).optional().or(z.literal('')),
  sourceCode: z.enum(['real', 'demo']),
  reason: arabicReason,
})

export const documentFormSchema = z.object({
  storageBucket: z.string().trim().min(3, 'معرّف التخزين مطلوب').max(120),
  storageKey: z.string().trim().min(3, 'مفتاح المستند مطلوب').max(512),
  mimeType: z.string().trim().min(3, 'نوع الملف مطلوب').max(120),
  sizeBytes: z.coerce.number().int().min(1, 'حجم الملف غير صالح').max(10485760),
  checksumSha256: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/, 'بصمة الملف غير صالحة'),
  categoryCode: z.enum(['lab_report', 'imaging', 'referral', 'discharge_summary', 'consent', 'other']),
  title: z.string().trim().min(1, 'عنوان المستند مطلوب').max(200),
  documentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ غير صالح').optional().or(z.literal('')),
  isConfidential: z.boolean(),
  reason: arabicReason,
})

export type CreatePatientForm = z.infer<typeof createPatientFormSchema>
export type CreateAppointmentForm = z.infer<typeof createAppointmentFormSchema>
export type SignForm = z.infer<typeof signFormSchema>
export type NoteForm = z.infer<typeof noteFormSchema>
export type DiagnosisForm = z.infer<typeof diagnosisFormSchema>
export type PrescriptionItemForm = z.infer<typeof prescriptionItemFormSchema>
export type AmendPrescriptionForm = z.infer<typeof amendPrescriptionFormSchema>
export type LabOrderForm = z.infer<typeof labOrderFormSchema>
export type LabStatusForm = z.infer<typeof labStatusFormSchema>
export type ContraindicationCheckForm = z.infer<typeof contraindicationCheckFormSchema>
export type LabResultForm = z.infer<typeof labResultFormSchema>
export type VerifyLabResultForm = z.infer<typeof verifyLabResultFormSchema>
export type AllergyForm = z.infer<typeof allergyFormSchema>
export type ObservationForm = z.infer<typeof observationFormSchema>
export type DocumentForm = z.infer<typeof documentFormSchema>
