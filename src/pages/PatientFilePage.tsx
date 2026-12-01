import { useState, type KeyboardEvent } from 'react'
import type { Navigate } from '../appRoutes'
import { useAuth } from '../auth/useAuth'
import {
  ConfirmAction,
  EmptyState,
  ErrorState,
  Field,
  FormDialog,
  FormErrors,
  LoadingState,
  SectionCard,
  StatusBadge,
} from '../components/clinical/ClinicalUi'
import { formatLocal, inputClass } from '../components/clinical/clinicalUiUtils'
import { AppShell } from '../components/layout/AppShell'
import { useClinicalPermission } from '../hooks/useClinicalPermission'
import { usePlatformResource } from '../hooks/usePlatformResource'
import { useSubmitLock } from '../hooks/useSubmitLock'
import { ApiError } from '../lib/authApi'
import {
  clinicalApi,
  observationSourceLabel,
  type ClinicalEncounter,
  type ClinicalMedication,
  type ClinicalPatient,
  type ContraindicationCheck,
  type PatientRecord,
} from '../lib/clinicalApi'
import {
  allergyFormSchema,
  amendPrescriptionFormSchema,
  contraindicationCheckFormSchema,
  diagnosisFormSchema,
  documentFormSchema,
  labOrderFormSchema,
  labStatusFormSchema,
  noteFormSchema,
  observationFormSchema,
  prescriptionItemFormSchema,
  signFormSchema,
} from '../schemas/clinical'

type PatientFilePageProps = {
  navigate?: Navigate
  patientMrn?: string
  patientName?: string
  appointmentId?: string
  appointmentCode?: string
  examinationContext?: string
  encounterId?: string | null
}

type DialogName =
  | 'note'
  | 'diagnosis'
  | 'prescription'
  | 'item'
  | 'amend'
  | 'lab'
  | 'labStatus'
  | 'signEncounter'
  | 'signPrescription'
  | 'allergy'
  | 'verifyAllergy'
  | 'observation'
  | 'document'

type RecordTab = 'overview' | 'allergies' | 'observations' | 'documents'

type NoteDraft = { noteType: string; body: string; reason: string }
type DiagnosisDraft = { code: string; description: string; isPrimary: boolean; reason: string }
type PrescriptionDraft = { notes: string; reason: string }
type ItemDraft = {
  medicationId: string
  medicationName: string
  dose: string
  routeCode: string
  frequencyCode: string
  durationDays: string
  reason: string
}
type AmendDraft = { action: 'correct' | 'void' | 'discontinue' | 'complete'; reason: string }
type LabDraft = { testName: string; priorityCode: 'routine' | 'urgent' | 'stat'; reason: string }
type LabStatusDraft = { status: 'in_progress' | 'completed' | 'cancelled'; reason: string }
type AllergyDraft = {
  substance: string
  reaction: string
  severityCode: 'mild' | 'moderate' | 'severe'
  criticalFlag: boolean
  reason: string
}
type ObservationDraft = { code: string; value: string; unit: string; sourceCode: 'real' | 'demo'; reason: string }
type DocumentDraft = {
  storageBucket: string
  storageKey: string
  mimeType: string
  sizeBytes: string
  checksumSha256: string
  categoryCode: 'lab_report' | 'imaging' | 'referral' | 'discharge_summary' | 'consent' | 'other'
  title: string
  documentDate: string
  isConfidential: boolean
  reason: string
}

const recordTabs: Array<{ id: RecordTab; label: string }> = [
  { id: 'overview', label: 'نظرة عامة' },
  { id: 'allergies', label: 'الحساسيات' },
  { id: 'observations', label: 'القياسات' },
  { id: 'documents', label: 'المستندات' },
]

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const blankNote: NoteDraft = { noteType: 'chief_complaint', body: '', reason: '' }
const blankDiagnosis: DiagnosisDraft = { code: '', description: '', isPrimary: false, reason: '' }
const blankPrescription: PrescriptionDraft = { notes: '', reason: '' }
const blankItem: ItemDraft = {
  medicationId: '',
  medicationName: '',
  dose: '',
  routeCode: '',
  frequencyCode: '',
  durationDays: '',
  reason: '',
}
const blankAmend: AmendDraft = { action: 'void', reason: '' }
const blankLab: LabDraft = { testName: '', priorityCode: 'routine', reason: '' }
const blankLabStatus: LabStatusDraft = { status: 'in_progress', reason: '' }
const blankAllergy: AllergyDraft = { substance: '', reaction: '', severityCode: 'moderate', criticalFlag: false, reason: '' }
const blankObservation: ObservationDraft = { code: '', value: '', unit: '', sourceCode: 'real', reason: '' }
const blankDocument: DocumentDraft = {
  storageBucket: '',
  storageKey: '',
  mimeType: '',
  sizeBytes: '',
  checksumSha256: '',
  categoryCode: 'other',
  title: '',
  documentDate: '',
  isConfidential: false,
  reason: '',
}

function errorsFrom(error: unknown): Record<string, string[]> {
  return error instanceof ApiError ? error.fieldErrors : {}
}

function messageFrom(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function PatientFilePageInner({
  navigate,
  patientMrn,
  patientName,
  appointmentId,
  appointmentCode,
  examinationContext,
  encounterId,
}: PatientFilePageProps) {
  const { me } = useAuth()
  const canRead = useClinicalPermission('tenant.patients.read')
  const canWriteNote = useClinicalPermission('tenant.encounters.create')
  const canSignEncounter = useClinicalPermission('tenant.encounters.sign')
  const canManageDiagnosis = useClinicalPermission('tenant.diagnoses.manage')
  const canCreatePrescription = useClinicalPermission('tenant.prescriptions.create')
  const canCheckContraindication = useClinicalPermission('tenant.prescriptions.check')
  const canSignPrescription = useClinicalPermission('tenant.prescriptions.sign')
  const canOrderLab = useClinicalPermission('tenant.labs.order')
  const canManageAllergy = useClinicalPermission('tenant.allergies.manage')
  const canVerifyAllergy = useClinicalPermission('tenant.allergies.verify')
  const canRecordVitals = useClinicalPermission('tenant.vitals.record')
  const canLinkDocument = useClinicalPermission('tenant.patients.update')
  const { submitting, runSubmit } = useSubmitLock()

  const [revision, setRevision] = useState(0)
  const [activeTab, setActiveTab] = useState<RecordTab>('overview')
  const [announcement, setAnnouncement] = useState('')
  const [explicitEncounterId, setExplicitEncounterId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogName | null>(null)
  const [targetId, setTargetId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [submitError, setSubmitError] = useState('')
  const [noteDraft, setNoteDraft] = useState<NoteDraft>(blankNote)
  const [diagnosisDraft, setDiagnosisDraft] = useState<DiagnosisDraft>(blankDiagnosis)
  const [prescriptionDraft, setPrescriptionDraft] = useState<PrescriptionDraft>(blankPrescription)
  const [itemDraft, setItemDraft] = useState<ItemDraft>(blankItem)
  const [checkResult, setCheckResult] = useState<ContraindicationCheck | null>(null)
  const [prescriptionChecks, setPrescriptionChecks] = useState<ContraindicationCheck[]>([])
  const [amendDraft, setAmendDraft] = useState<AmendDraft>(blankAmend)
  const [labDraft, setLabDraft] = useState<LabDraft>(blankLab)
  const [labStatusDraft, setLabStatusDraft] = useState<LabStatusDraft>(blankLabStatus)
  const [allergyDraft, setAllergyDraft] = useState<AllergyDraft>(blankAllergy)
  const [observationDraft, setObservationDraft] = useState<ObservationDraft>(blankObservation)
  const [documentDraft, setDocumentDraft] = useState<DocumentDraft>(blankDocument)
  const [signReason, setSignReason] = useState('')

  const go: Navigate = (route, params) => navigate?.(route, params)
  const notify = (message: string) => setAnnouncement(message)
  const reload = () => setRevision((value) => value + 1)

  const patientResource = usePlatformResource<ClinicalPatient>(async () => {
    const reference = patientMrn ?? ''
    if (uuidPattern.test(reference)) return clinicalApi.getPatient(reference)
    // Never auto-select the first search hit: an ambiguous patient reference
    // could attach notes or prescriptions to the wrong chart.
    const result = await clinicalApi.listPatients({ search: reference, pageSize: 100 })
    const matches = result.items.filter((item) => item.mrn === reference)
    if (matches.length === 0) throw new Error('لم يتم العثور على المريض المطلوب.')
    if (matches.length > 1) throw new Error('المعرّف غامض؛ استخدم معرّف المريض الثابت أو MRN الدقيق.')
    return matches[0]
  }, `patient:${patientMrn ?? ''}:${revision}`, Boolean(patientMrn) && canRead)

  const patient = patientResource.state.data
  const recordResource = usePlatformResource<PatientRecord>(
    () => clinicalApi.getPatientRecord(patient!.id),
    `record:${patient?.id ?? ''}:${revision}`,
    Boolean(patient?.id) && canRead,
  )
  const medicationCatalog = usePlatformResource<{ items: ClinicalMedication[] }>(
    () => clinicalApi.listMedications({ pageSize: 200, active: 'active' }),
    'medication-catalog',
    canCreatePrescription || canCheckContraindication,
  )

  const clearDraftState = () => {
    setDialog(null)
    setTargetId(null)
    setConfirming(false)
    setErrors({})
    setSubmitError('')
    setNoteDraft(blankNote)
    setDiagnosisDraft(blankDiagnosis)
    setPrescriptionDraft(blankPrescription)
    setItemDraft(blankItem)
    setCheckResult(null)
    setPrescriptionChecks([])
    setAmendDraft(blankAmend)
    setLabDraft(blankLab)
    setLabStatusDraft(blankLabStatus)
    setAllergyDraft(blankAllergy)
    setObservationDraft(blankObservation)
    setDocumentDraft(blankDocument)
    setSignReason('')
  }

  const openDialog = (name: DialogName, id: string | null = null) => {
    setDialog(name)
    setTargetId(id)
    setConfirming(false)
    setErrors({})
    setSubmitError('')
    if (name === 'item') setCheckResult(null)
  }

  const switchEncounter = (id: string) => {
    if (id === (explicitEncounterId ?? encounterId)) return
    setExplicitEncounterId(id)
    clearDraftState()
  }

  const applyParse = <T,>(parsed: { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } }): T | null => {
    if (parsed.success) return parsed.data
    const next: Record<string, string[]> = {}
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? 'form')
      next[field] = [...(next[field] ?? []), issue.message]
    }
    setErrors(next)
    return null
  }

  const record = recordResource.state.data
  const encounters = record?.sections.encounters ?? []
  const prescriptions = record?.sections.prescriptions ?? []
  const labOrders = record?.sections.labOrders ?? []
  const invalidEncounterQuery = Boolean(encounterId) && !uuidPattern.test(encounterId ?? '')
  const requestedEncounterId = invalidEncounterQuery ? null : encounterId ?? null
  const selectedEncounterId = explicitEncounterId ?? requestedEncounterId

  const activeEncounter: ClinicalEncounter | null = selectedEncounterId
    ? encounters.find((item) => item.id === selectedEncounterId && item.patientId === patient?.id) ?? null
    : null

  const targetNotice = (() => {
    if (invalidEncounterQuery) return 'معرّف الزيارة في الرابط غير صالح. افتح الملف من قائمة المواعيد أو اختر زيارة من القائمة.'
    if (recordResource.state.status !== 'ready' || !record) return ''
    if (!selectedEncounterId) return 'لا توجد زيارة طبية محددة للعمل. اختر زيارة من القائمة أو افتح الملف برابط زيارة صالح.'
    if (!activeEncounter) return 'الزيارة المحددة غير موجودة في ملف هذا المريض. لا يمكن استخدام زيارة مريض آخر أو زيارة غير معروفة.'
    if (activeEncounter.status === 'signed') return 'هذه الزيارة موقّعة وسجلها للقراءة فقط. لا يمكن إضافة ملاحظات أو تشخيصات أو وصفات إليها.'
    return ''
  })()

  const canEditActive = Boolean(activeEncounter && !targetNotice)
  const activeEncounterId = activeEncounter?.id ?? null

  const requireActiveEncounter = (): ClinicalEncounter | null => {
    if (!patient?.id || !activeEncounter || !canEditActive) {
      setSubmitError('لا يمكن الحفظ بدون زيارة طبية محددة وصالحة للمريض الحالي.')
      return null
    }
    return activeEncounter
  }

  const submitNote = () => {
    const value = applyParse(noteFormSchema.safeParse(noteDraft))
    const encounter = requireActiveEncounter()
    if (!value || !encounter) return
    void runSubmit(async () => {
      try {
        await clinicalApi.addNote(encounter.id, value)
        setDialog(null)
        setNoteDraft(blankNote)
        notify('تمت إضافة الملاحظة للزيارة المحددة.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر إضافة الملاحظة.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitDiagnosis = () => {
    const value = applyParse(diagnosisFormSchema.safeParse(diagnosisDraft))
    const encounter = requireActiveEncounter()
    if (!value || !encounter) return
    void runSubmit(async () => {
      try {
        await clinicalApi.addDiagnosis(encounter.id, {
          ...value,
          ...(value.code ? { code: value.code } : {}),
          description: value.description,
        })
        setDialog(null)
        setDiagnosisDraft(blankDiagnosis)
        notify('تم تسجيل التشخيص للزيارة المحددة.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر تسجيل التشخيص.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitPrescription = () => {
    const value = applyParse(signFormSchema.safeParse(prescriptionDraft))
    const encounter = requireActiveEncounter()
    if (!value || !encounter || !patient?.id) return
    void runSubmit(async () => {
      try {
        await clinicalApi.createPrescription({
          patientId: patient.id,
          encounterId: encounter.id,
          notes: [prescriptionDraft.notes.trim(), value.reason].filter(Boolean).join('\n'),
        })
        setDialog(null)
        setPrescriptionDraft(blankPrescription)
        notify('تم إنشاء مسودة الوصفة للزيارة المحددة.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر إنشاء الوصفة.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const requestSignEncounter = () => {
    const value = applyParse(signFormSchema.safeParse({ reason: signReason }))
    if (!value || !targetId) return
    setConfirming(true)
  }

  const confirmSignEncounter = () => {
    if (!targetId) return
    void runSubmit(async () => {
      try {
        await clinicalApi.signEncounter(targetId, signReason.trim())
        setDialog(null)
        notify('تم توقيع الزيارة الطبية.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر توقيع الزيارة.'))
      }
    })
  }

  const requestSignPrescription = async () => {
    const value = applyParse(signFormSchema.safeParse({ reason: signReason }))
    if (!value || !targetId) return
    try {
      const result = await clinicalApi.listContraindicationChecks(targetId)
      setPrescriptionChecks(result.items)
      const conflict = result.items.find((item) => item.resultCode === 'conflict')
      if (conflict) {
        setSubmitError(conflict.reason)
        setConfirming(false)
        return
      }
      setSubmitError('')
      setConfirming(true)
    } catch (error) {
      setSubmitError(messageFrom(error, 'تعذر قراءة فحوصات التعارض قبل التوقيع.'))
    }
  }

  const confirmSignPrescription = () => {
    if (!targetId) return
    void runSubmit(async () => {
      try {
        await clinicalApi.signPrescription(targetId, signReason.trim())
        setDialog(null)
        notify('تم توقيع الوصفة.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر توقيع الوصفة.'))
      }
    })
  }

  const runContraindicationCheck = () => {
    const value = applyParse(
      contraindicationCheckFormSchema.safeParse({
        medicationId: itemDraft.medicationId,
        reason: itemDraft.reason,
      }),
    )
    if (!value || !targetId) return
    void runSubmit(async () => {
      try {
        const result = await clinicalApi.checkContraindication(targetId, value)
        setCheckResult(result)
        notify(
          result.resultCode === 'conflict'
            ? 'تم تسجيل تعارض مع حساسية موثقة؛ لا يمكن إضافة هذا الدواء.'
            : result.resultCode === 'unknown'
              ? 'الفحص غير حاسم؛ لم يتم العثور على ربط بالكتالوج.'
              : 'لا يوجد تطابق مع الحساسيات الموثقة المسجلة.',
        )
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر إجراء فحص التعارض.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitItem = () => {
    const parsed = prescriptionItemFormSchema.safeParse({
      ...itemDraft,
      durationDays: itemDraft.durationDays ? Number(itemDraft.durationDays) : undefined,
    })
    const value = applyParse(parsed)
    if (!value || !targetId) return
    if (checkResult?.resultCode === 'conflict') {
      setSubmitError('يوجد تعارض موثق؛ لا يمكن إضافة هذا الدواء للوصفة.')
      return
    }
    void runSubmit(async () => {
      try {
        await clinicalApi.addPrescriptionItem(targetId, {
          ...value,
          medicationId: value.medicationId || undefined,
          ...(value.durationDays ? { durationDays: value.durationDays } : {}),
        })
        setDialog(null)
        setItemDraft(blankItem)
        setCheckResult(null)
        notify(
          checkResult?.resultCode === 'unknown'
            ? 'تمت إضافة الدواء. فحص التعارض غير حاسم، ويجب مراجعته سريرياً.'
            : 'تمت إضافة الدواء للوصفة.',
        )
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر إضافة الدواء.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const requestAmend = () => {
    const value = applyParse(amendPrescriptionFormSchema.safeParse(amendDraft))
    if (!value || !targetId) return
    setConfirming(true)
  }

  const confirmAmend = () => {
    if (!targetId) return
    void runSubmit(async () => {
      try {
        await clinicalApi.amendPrescription(targetId, amendDraft)
        setDialog(null)
        notify(
          amendDraft.action === 'void'
            ? 'تم إلغاء الوصفة بنسخة معدلة دون تغيير الأصل.'
            : 'تم إنشاء نسخة معدلة من الوصفة دون تغيير الأصل.',
        )
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر تعديل الوصفة.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitLab = () => {
    const value = applyParse(labOrderFormSchema.safeParse(labDraft))
    if (!value || !patient?.id || !activeEncounterId) return
    void runSubmit(async () => {
      try {
        await clinicalApi.createLabOrder({
          patientId: patient.id,
          encounterId: activeEncounterId,
          testName: value.testName,
          priorityCode: value.priorityCode,
          ...(value.reason ? { notes: value.reason } : {}),
        })
        setDialog(null)
        setLabDraft(blankLab)
        notify('تم إرسال طلب التحليل للزيارة المحددة.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر إرسال طلب التحليل.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitLabStatus = () => {
    const value = applyParse(labStatusFormSchema.safeParse(labStatusDraft))
    if (!value || !targetId) return
    void runSubmit(async () => {
      try {
        await clinicalApi.changeLabOrderStatus(targetId, value.status, value.reason)
        setDialog(null)
        notify('تم تحديث حالة طلب التحليل.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر تحديث حالة الطلب.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitAllergy = () => {
    const value = applyParse(allergyFormSchema.safeParse(allergyDraft))
    if (!value || !patient?.id) return
    void runSubmit(async () => {
      try {
        await clinicalApi.createAllergy(patient.id, {
          substance: value.substance,
          reaction: value.reaction || undefined,
          severityCode: value.severityCode,
          criticalFlag: value.criticalFlag,
          ...(value.supersedesId ? { supersedesId: value.supersedesId } : {}),
          reason: value.reason,
        })
        setDialog(null)
        setAllergyDraft(blankAllergy)
        notify('تم تسجيل الحساسية. التوثيق إجراء منفصل يتطلب صلاحية وجلسة حديثة.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر تسجيل الحساسية.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitAllergyVerification = () => {
    const value = applyParse(signFormSchema.safeParse({ reason: signReason }))
    if (!value || !targetId) return
    void runSubmit(async () => {
      try {
        await clinicalApi.verifyAllergy(targetId, { reason: value.reason })
        setDialog(null)
        notify('تم توثيق الحساسية باسم المستخدم ووقت التوثيق المسجلين على الخادم.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر توثيق الحساسية.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitObservation = () => {
    const value = applyParse(observationFormSchema.safeParse(observationDraft))
    const encounter = requireActiveEncounter()
    if (!value || !encounter || !patient?.id) return
    void runSubmit(async () => {
      try {
        await clinicalApi.createObservation({
          patientId: patient.id,
          encounterId: encounter.id,
          code: value.code,
          value: value.value,
          unit: value.unit || undefined,
          sourceCode: value.sourceCode,
          reason: value.reason,
        })
        setDialog(null)
        setObservationDraft(blankObservation)
        notify('تم تسجيل القياس مع تحديد مصدره بوضوح.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر تسجيل القياس.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const submitDocument = () => {
    const value = applyParse(documentFormSchema.safeParse(documentDraft))
    if (!value || !patient?.id) return
    void runSubmit(async () => {
      try {
        await clinicalApi.createDocument(patient.id, {
          storageBucket: value.storageBucket,
          storageKey: value.storageKey,
          mimeType: value.mimeType,
          sizeBytes: value.sizeBytes,
          checksumSha256: value.checksumSha256,
          categoryCode: value.categoryCode,
          title: value.title,
          documentDate: value.documentDate || undefined,
          isConfidential: value.isConfidential,
          reason: value.reason,
        })
        setDialog(null)
        setDocumentDraft(blankDocument)
        notify('تم ربط بيانات المستند الوصفية. لا يتوفر رابط تنزيل حالياً.')
        reload()
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر ربط المستند.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  const tabKeyboard = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const next = recordTabs[(index + delta + recordTabs.length) % recordTabs.length]!
    setActiveTab(next.id)
    document.getElementById(`record-tab-${next.id}`)?.focus()
  }

  const printRecord = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') window.print()
  }

  return (
    <AppShell
      active="record"
      navigate={go}
      onAction={notify}
      breadcrumb="الملف الطبي للمريض"
      contentClassName="bg-slate-50"
      navVariant="doctor"
      userFullName={me?.user.fullName}
      userRole={me?.memberships[0]?.roleName}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        {!patientMrn ? <EmptyState message="افتح الملف من قائمة المرضى أو المواعيد لاختيار مريض." /> : null}
        {patientMrn && !canRead ? <EmptyState message="لا تملك صلاحية قراءة الملف الطبي." /> : null}

        {patientResource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل بيانات المريض..." /> : null}
        {patientResource.state.status === 'error' ? <ErrorState message={patientResource.state.error} onRetry={patientResource.reload} /> : null}

        {patient ? (
          <>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">{patientName ?? patient.fullName}</h1>
                  <p className="mt-1 font-mono text-xs text-slate-500" dir="ltr">
                    {patient.mrn} · {patient.phoneE164 ?? '—'} · {patient.dateOfBirth ?? '—'}
                  </p>
                </div>
                <StatusBadge status={patient.status} />
              </div>
              {appointmentCode || appointmentId || examinationContext ? (
                <p className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-xs text-teal-800">
                  سياق الموعد: {appointmentCode ?? appointmentId ?? '—'} {examinationContext ?? ''}
                </p>
              ) : null}
            </div>

            {submitError ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{submitError}</p> : null}
            {recordResource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل الملف الطبي..." /> : null}
            {recordResource.state.status === 'error' ? <ErrorState message={recordResource.state.error} onRetry={recordResource.reload} /> : null}

            {recordResource.state.status === 'ready' && record ? (
              <section className="flex w-full flex-col gap-4" aria-label="أقسام الملف الطبي">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2">
                  <div role="tablist" aria-label="أقسام الملف الطبي" className="flex flex-wrap gap-1">
                    {recordTabs.map((tab, index) => (
                      <button
                        key={tab.id}
                        id={`record-tab-${tab.id}`}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === tab.id}
                        aria-controls={`record-panel-${tab.id}`}
                        tabIndex={activeTab === tab.id ? 0 : -1}
                        onKeyDown={(event) => tabKeyboard(event, index)}
                        onClick={() => setActiveTab(tab.id)}
                        className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          activeTab === tab.id ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={printRecord}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    طباعة الملف
                  </button>
                </div>

                {activeTab === 'overview' ? (
                <div id="record-panel-overview" role="tabpanel" aria-labelledby="record-tab-overview" className="grid w-full grid-cols-1 gap-4 xl:grid-cols-2">
                <SectionCard title="الخط الزمني السريري">
                  {record.timeline.length === 0 ? <EmptyState message="لا توجد أحداث سريرية بعد." /> : (
                    <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto text-xs text-slate-700">
                      {record.timeline.map((item) => (
                        <li key={`${item.kind}:${item.id}`} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                          <span className="flex min-w-0 flex-col gap-1">
                            <span className="font-semibold text-slate-800">{item.label}</span>
                            <span className="truncate text-[10px] text-slate-500">
                              {item.kind} · <span dir="ltr">{item.id}</span>
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-500" dir="ltr">{formatLocal(item.at)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </SectionCard>

                <SectionCard
                  title="الزيارات الطبية"
                  action={
                    canWriteNote && canEditActive ? (
                      <button
                        type="button"
                        disabled={submitting}
                        className="rounded-md border border-slate-300 px-2 py-1 text-[11px] disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => openDialog('note')}
                      >
                        إضافة ملاحظة
                      </button>
                    ) : null
                  }
                >
                  {targetNotice ? (
                    <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                      {targetNotice}
                    </p>
                  ) : null}
                  {activeEncounter ? (
                    <p className="rounded-lg bg-teal-50 px-3 py-2 text-[11px] text-teal-800">
                      الزيارة المحددة للعمل: <span dir="ltr">{activeEncounter.id}</span>
                    </p>
                  ) : null}
                  {encounters.length === 0 ? <EmptyState message="لا توجد زيارات مسجلة." /> : (
                    <ul className="flex flex-col gap-2">
                      {encounters.map((encounter: ClinicalEncounter) => {
                        const isSelected = encounter.id === selectedEncounterId
                        const isReadOnly = encounter.status === 'signed'
                        return (
                          <li key={encounter.id} className={`rounded-lg border px-3 py-2 text-xs ${isSelected ? 'border-teal-500 bg-teal-50/40' : 'border-slate-200'}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-800">{formatLocal(encounter.startedAt)}</span>
                              <StatusBadge status={encounter.status} />
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                aria-pressed={isSelected}
                                className="rounded-md border border-slate-300 px-2 py-1 text-[11px]"
                                onClick={() => switchEncounter(encounter.id)}
                              >
                                {isSelected ? 'الزيارة المحددة' : 'تحديد للعمل'}
                              </button>
                              {canManageDiagnosis && !isReadOnly && encounter.id === activeEncounterId ? (
                                <button type="button" className="rounded-md bg-sky-700 px-2 py-1 text-[11px] text-white" onClick={() => openDialog('diagnosis', encounter.id)}>
                                  تشخيص
                                </button>
                              ) : null}
                              {canSignEncounter && !isReadOnly ? (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  className="rounded-md bg-emerald-700 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                                  onClick={() => openDialog('signEncounter', encounter.id)}
                                >
                                  توقيع الزيارة
                                </button>
                              ) : null}
                            </div>
                            {isReadOnly ? <p className="mt-2 text-[11px] text-slate-500">سجل موقّع للقراءة فقط.</p> : null}
                            {encounter.notes?.length ? (
                              <ul className="mt-2 list-disc pr-5 text-[11px] text-slate-600">
                                {encounter.notes.map((note) => (
                                  <li key={note.id}>{note.noteType}: {note.body}</li>
                                ))}
                              </ul>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </SectionCard>

                <SectionCard title="التشخيصات">
                  {(record.sections.diagnoses ?? []).length === 0 ? <EmptyState message="لا توجد تشخيصات مسجلة." /> : (
                    <ul className="flex flex-col gap-2 text-xs text-slate-700">
                      {(record.sections.diagnoses ?? []).map((diagnosis) => (
                        <li key={diagnosis.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                          <span>
                            {diagnosis.code ? <span className="font-mono" dir="ltr">{diagnosis.code}</span> : null} {diagnosis.description}
                            {diagnosis.isPrimary ? ' (رئيسي)' : ''}
                          </span>
                          {diagnosis.supersededById ? <span className="text-[10px] text-slate-500">تم تصحيحه</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </SectionCard>

                <SectionCard
                  title="الوصفات الطبية"
                  action={
                    canCreatePrescription && canEditActive ? (
                      <button
                        type="button"
                        disabled={submitting}
                        className="rounded-md bg-teal-700 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => openDialog('prescription')}
                      >
                        وصفة جديدة
                      </button>
                    ) : null
                  }
                >
                  {prescriptions.length === 0 ? <EmptyState message="لا توجد وصفات مسجلة." /> : (
                    <ul className="flex flex-col gap-2 text-xs">
                      {prescriptions.map((prescription) => (
                        <li key={prescription.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                          <span className="text-slate-700">{formatLocal(prescription.prescribedAt)}</span>
                          <StatusBadge status={prescription.status} />
                          <div className="flex flex-wrap gap-2">
                            {canCreatePrescription && prescription.status === 'draft' ? (
                              <button type="button" className="rounded-md border border-slate-300 px-2 py-1 text-[11px]" onClick={() => openDialog('item', prescription.id)}>إضافة دواء</button>
                            ) : null}
                            {canSignPrescription && prescription.status === 'draft' ? (
                              <button
                                type="button"
                                className="rounded-md bg-emerald-700 px-2 py-1 text-[11px] text-white"
                                onClick={() => openDialog('signPrescription', prescription.id)}
                              >
                                توقيع
                              </button>
                            ) : null}
                            {canCreatePrescription && prescription.status !== 'draft' && !prescription.amendsPrescriptionId ? (
                              <button type="button" className="rounded-md bg-slate-900 px-2 py-1 text-[11px] text-white" onClick={() => openDialog('amend', prescription.id)}>تصحيح / إلغاء</button>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </SectionCard>

                <SectionCard
                  title="طلبات التحاليل"
                  action={
                    canOrderLab && canEditActive ? (
                      <button
                        type="button"
                        disabled={submitting}
                        className="rounded-md bg-sky-700 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => openDialog('lab')}
                      >
                        طلب جديد
                      </button>
                    ) : null
                  }
                >
                  {labOrders.length === 0 ? <EmptyState message="لا توجد طلبات تحليل." /> : (
                    <ul className="flex flex-col gap-2 text-xs">
                      {labOrders.map((order) => (
                        <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                          <span className="font-semibold text-slate-800">{order.testName}</span>
                          <StatusBadge status={order.status} />
                          {canOrderLab && ['ordered', 'in_progress'].includes(order.status) ? (
                            <button type="button" className="rounded-md bg-slate-900 px-2 py-1 text-[11px] text-white" onClick={() => openDialog('labStatus', order.id)}>
                              تحديث الحالة
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </SectionCard>
                </div>
                ) : null}

                {activeTab === 'allergies' ? (
                  <div id="record-panel-allergies" role="tabpanel" aria-labelledby="record-tab-allergies">
                    <SectionCard
                      title="الحساسيات المسجلة"
                      action={
                        canManageAllergy ? (
                          <button
                            type="button"
                            disabled={submitting}
                            className="rounded-md bg-teal-700 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() => openDialog('allergy')}
                          >
                            تسجيل حساسية
                          </button>
                        ) : null
                      }
                    >
                      <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                        الحساسية لا تُعتبر موثّقة إلا إذا كان لها وقت توثيق وموثّق مسجّلان على الخادم.
                      </p>
                      {(record.sections.allergies ?? []).length === 0 ? <EmptyState message="لا توجد حساسيات مسجلة." /> : (
                        <ul className="flex flex-col gap-2 text-xs">
                          {(record.sections.allergies ?? []).map((allergy) => (
                            <li key={allergy.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                              <span className="font-semibold text-slate-800">{allergy.substance}</span>
                              <span className="text-slate-600">{allergy.severityCode}{allergy.criticalFlag ? ' · حرجة' : ''}</span>
                              <span className={allergy.isVerified ? 'text-emerald-700' : 'text-amber-700'}>
                                {allergy.isVerified ? `موثّقة في ${formatLocal(allergy.verifiedAt)}` : 'غير موثّقة'}
                              </span>
                              {allergy.supersededById ? <span className="text-[10px] text-slate-500">تم تصحيحها</span> : null}
                              <div className="flex flex-wrap gap-2">
                                {canManageAllergy && !allergy.supersededById ? (
                                  <button
                                    type="button"
                                    className="rounded-md border border-slate-300 px-2 py-1 text-[11px]"
                                    onClick={() => openDialog('allergy', allergy.id)}
                                  >
                                    تسجيل تصحيح
                                  </button>
                                ) : null}
                                {canVerifyAllergy && allergy.isVerified === false ? (
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    className="rounded-md bg-emerald-700 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                                    onClick={() => openDialog('verifyAllergy', allergy.id)}
                                  >
                                    توثيق الحساسية
                                  </button>
                                ) : null}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </SectionCard>
                  </div>
                ) : null}

                {activeTab === 'observations' ? (
                  <div id="record-panel-observations" role="tabpanel" aria-labelledby="record-tab-observations">
                    <SectionCard
                      title="القياسات والعلامات الحيوية"
                      action={
                        canRecordVitals && canEditActive ? (
                          <button
                            type="button"
                            disabled={submitting}
                            className="rounded-md bg-sky-700 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() => openDialog('observation')}
                          >
                            تسجيل قياس
                          </button>
                        ) : null
                      }
                    >
                      {(record.sections.observations ?? []).length === 0 ? <EmptyState message="لا توجد قياسات مسجلة." /> : (
                        <ul className="flex flex-col gap-2 text-xs">
                          {(record.sections.observations ?? []).map((observation) => (
                            <li key={observation.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                              <span className="font-mono" dir="ltr">{observation.code}</span>
                              <span>{observation.value} {observation.unit ?? ''}</span>
                              <span className={observation.isDemo ? 'text-amber-700' : 'text-emerald-700'}>
                                {observationSourceLabel(observation.sourceCode)}
                              </span>
                              <span className="text-[10px] text-slate-500" dir="ltr">{formatLocal(observation.recordedAt)}</span>
                              {observation.supersededById ? <span className="text-[10px] text-slate-500">تم تصحيحه</span> : null}
                            </li>
                          ))}
                        </ul>
                      )}
                    </SectionCard>
                  </div>
                ) : null}

                {activeTab === 'documents' ? (
                  <div id="record-panel-documents" role="tabpanel" aria-labelledby="record-tab-documents">
                    <SectionCard
                      title="المستندات المرتبطة"
                      action={
                        canLinkDocument ? (
                          <button
                            type="button"
                            disabled={submitting}
                            className="rounded-md bg-slate-900 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() => openDialog('document')}
                          >
                            ربط مستند
                          </button>
                        ) : null
                      }
                    >
                      <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                        يتم ربط بيانات وصفية فقط؛ لا يوجد مزوّد تخزين خاص في هذه المرحلة ولا رابط تنزيل متاح.
                      </p>
                      {(record.sections.documents ?? []).length === 0 ? <EmptyState message="لا توجد مستندات مرتبطة." /> : (
                        <ul className="flex flex-col gap-2 text-xs">
                          {(record.sections.documents ?? []).map((document) => (
                            <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                              <span className="font-semibold text-slate-800">{document.title}</span>
                              <span className="text-slate-600">{document.categoryCode} · {document.documentDate ?? '—'}</span>
                              <span className="text-[10px] text-slate-500">فحص: {document.scanStatus} · رفع: {document.uploadStatus}</span>
                              <span className="text-[10px] text-slate-500">لا يوجد رابط تنزيل حالياً</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </SectionCard>
                  </div>
                ) : null}

                <section data-testid="record-print-sheet" aria-label="نسخة طباعة الملف الطبي" className="record-print-only">
                  <h2>ملف طبي — نسخة للطباعة</h2>
                  <p>المريض: {patient.fullName} · الرقم الطبي: {patient.mrn}</p>
                  <h3>الزيارات والملاحظات</h3>
                  <ul>
                    {encounters.map((encounter) => (
                      <li key={encounter.id}>
                        {formatLocal(encounter.startedAt)} — {encounter.status}
                        {(encounter.notes ?? []).map((note) => ` ${note.noteType}: ${note.body}`).join('')}
                      </li>
                    ))}
                  </ul>
                  <h3>التشخيصات</h3>
                  <ul>{(record.sections.diagnoses ?? []).map((diagnosis) => <li key={diagnosis.id}>{diagnosis.description}</li>)}</ul>
                  <h3>الحساسيات</h3>
                  <ul>
                    {(record.sections.allergies ?? []).map((allergy) => (
                      <li key={allergy.id}>
                        {allergy.substance} — {allergy.isVerified ? `موثّقة في ${formatLocal(allergy.verifiedAt)}` : 'غير موثّقة'}
                      </li>
                    ))}
                  </ul>
                  <h3>القياسات</h3>
                  <ul>
                    {(record.sections.observations ?? []).map((observation) => (
                      <li key={observation.id}>
                        {observation.code}: {observation.value} {observation.unit ?? ''} — {observationSourceLabel(observation.sourceCode)}
                      </li>
                    ))}
                  </ul>
                  <h3>المستندات</h3>
                  <ul>{(record.sections.documents ?? []).map((document) => <li key={document.id}>{document.title} — {document.categoryCode}</li>)}</ul>
                  <p className="record-print-disclaimer">
                    مستخرج من بيانات الخادم حسب الصلاحيات، ولا يُعد شهادة طبية أو تأكيداً قانونياً.
                  </p>
                </section>
              </section>
            ) : null}
          </>
        ) : null}
      </div>

      {dialog === 'note' ? (
        <FormDialog title="إضافة ملاحظة سريرية" onClose={() => setDialog(null)}>
          <Field label="النوع">
            <select className={inputClass} value={noteDraft.noteType} onChange={(event) => setNoteDraft({ ...noteDraft, noteType: event.target.value })}>
              {['chief_complaint', 'history', 'examination', 'assessment', 'plan', 'note'].map((type) => (
                <option key={type} value={type}>{type.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </Field>
          <Field label="النص" error={errors.body?.[0]}>
            <textarea className={inputClass} rows={4} value={noteDraft.body} onChange={(event) => setNoteDraft({ ...noteDraft, body: event.target.value })} />
          </Field>
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={noteDraft.reason} onChange={(event) => setNoteDraft({ ...noteDraft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitNote} disabled={submitting} className="rounded-lg bg-teal-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">حفظ</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'diagnosis' ? (
        <FormDialog title="تسجيل تشخيص" onClose={() => setDialog(null)}>
          <Field label="رمز ICD-10 (اختياري)" error={errors.code?.[0]}>
            <input className={inputClass} dir="ltr" value={diagnosisDraft.code} onChange={(event) => setDiagnosisDraft({ ...diagnosisDraft, code: event.target.value })} />
          </Field>
          <Field label="وصف التشخيص" error={errors.description?.[0]}>
            <input className={inputClass} value={diagnosisDraft.description} onChange={(event) => setDiagnosisDraft({ ...diagnosisDraft, description: event.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={diagnosisDraft.isPrimary} onChange={(event) => setDiagnosisDraft({ ...diagnosisDraft, isPrimary: event.target.checked })} />
            تشخيص رئيسي
          </label>
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={diagnosisDraft.reason} onChange={(event) => setDiagnosisDraft({ ...diagnosisDraft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitDiagnosis} disabled={submitting} className="rounded-lg bg-teal-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">حفظ</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'prescription' ? (
        <FormDialog title="إنشاء وصفة طبية" onClose={() => setDialog(null)}>
          <Field label="ملاحظات (اختياري)">
            <textarea className={inputClass} rows={3} value={prescriptionDraft.notes} onChange={(event) => setPrescriptionDraft({ ...prescriptionDraft, notes: event.target.value })} />
          </Field>
          <Field label="سبب إنشاء الوصفة" error={errors.reason?.[0]}>
            <input className={inputClass} value={prescriptionDraft.reason} onChange={(event) => setPrescriptionDraft({ ...prescriptionDraft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitPrescription} disabled={submitting} className="rounded-lg bg-teal-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">إنشاء</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'signEncounter' ? (
        <FormDialog title="توقيع الزيارة" onClose={() => setDialog(null)}>
          {confirming ? (
            <ConfirmAction
              prompt="بعد التوقيع تصبح الزيارة للقراءة فقط. هل تريد المتابعة؟"
              confirmLabel="تأكيد التوقيع"
              busy={submitting}
              onCancel={() => setConfirming(false)}
              onConfirm={confirmSignEncounter}
            />
          ) : (
            <>
              <Field label="سبب التوقيع" error={errors.reason?.[0]}>
                <input className={inputClass} value={signReason} onChange={(event) => setSignReason(event.target.value)} />
              </Field>
              <FormErrors errors={errors} />
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={requestSignEncounter} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs text-white">متابعة</button></div>
            </>
          )}
        </FormDialog>
      ) : null}

      {dialog === 'signPrescription' ? (
        <FormDialog title="توقيع الوصفة" onClose={() => setDialog(null)}>
          {confirming ? (
            <ConfirmAction
              prompt="بعد التوقيع لا يمكن تعديل الوصفة مباشرة. هل تريد المتابعة؟"
              confirmLabel="تأكيد التوقيع"
              busy={submitting}
              onCancel={() => setConfirming(false)}
              onConfirm={confirmSignPrescription}
            />
          ) : (
            <>
              <Field label="سبب التوقيع" error={errors.reason?.[0]}>
                <input className={inputClass} value={signReason} onChange={(event) => setSignReason(event.target.value)} />
              </Field>
              {prescriptionChecks.length > 0 ? (
                <div className="rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-700">
                  <p className="font-semibold text-slate-900">نتائج فحص التعارض المسجلة:</p>
                  <ul className="mt-1 space-y-1">
                    {prescriptionChecks.slice(0, 5).map((item) => (
                      <li key={item.checkId}>
                        {item.medicationName}: {item.resultCode === 'conflict' ? 'تعارض' : item.resultCode === 'unknown' ? 'غير حاسم' : 'لا يوجد تطابق'}
                      </li>
                    ))}
                  </ul>
                  {prescriptionChecks.some((item) => item.resultCode === 'unknown') ? (
                    <p className="mt-1 text-amber-800">بعض الأدوية لم يتم فحصها مقابل الكتالوج؛ لا يُعد ذلك تأكيداً للسلامة.</p>
                  ) : null}
                </div>
              ) : null}
              <FormErrors errors={errors} />
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={requestSignPrescription} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs text-white">متابعة</button></div>
            </>
          )}
        </FormDialog>
      ) : null}

      {dialog === 'item' ? (
        <FormDialog title="إضافة دواء للوصفة" onClose={() => setDialog(null)}>
          <Field label="الدواء من كتالوج العيادة" error={errors.medicationId?.[0]}>
            <select
              className={inputClass}
              value={itemDraft.medicationId}
              onChange={(event) => {
                const selected = (medicationCatalog.state.data?.items ?? []).find((item) => item.id === event.target.value)
                setItemDraft({
                  ...itemDraft,
                  medicationId: event.target.value,
                  medicationName: selected?.displayName ?? itemDraft.medicationName,
                })
                setCheckResult(null)
              }}
            >
              <option value="">دواء حر (بدون ربط بالكتالوج) — فحص التعارض غير حاسم</option>
              {(medicationCatalog.state.data?.items ?? []).map((medication) => (
                <option key={medication.id} value={medication.id}>
                  {medication.displayName} — {medication.genericName}
                </option>
              ))}
            </select>
          </Field>
          {medicationCatalog.state.status === 'loading' ? <p className="text-[11px] text-slate-500">جارٍ تحميل الكتالوج...</p> : null}
          {medicationCatalog.state.status === 'error' ? <p className="text-[11px] text-rose-700">تعذر تحميل الكتالوج؛ يمكن إدخال دواء حر مع تنبيه بعدم حسم فحص التعارض.</p> : null}
          <Field label="اسم الدواء" error={errors.medicationName?.[0]}><input className={inputClass} value={itemDraft.medicationName} onChange={(event) => setItemDraft({ ...itemDraft, medicationName: event.target.value })} /></Field>
          <Field label="الجرعة" error={errors.dose?.[0]}><input className={inputClass} value={itemDraft.dose} onChange={(event) => setItemDraft({ ...itemDraft, dose: event.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="طريقة الإعطاء" error={errors.routeCode?.[0]}><input className={inputClass} value={itemDraft.routeCode} onChange={(event) => setItemDraft({ ...itemDraft, routeCode: event.target.value })} /></Field>
            <Field label="التكرار" error={errors.frequencyCode?.[0]}><input className={inputClass} value={itemDraft.frequencyCode} onChange={(event) => setItemDraft({ ...itemDraft, frequencyCode: event.target.value })} /></Field>
          </div>
          <Field label="المدة بالأيام" error={errors.durationDays?.[0]}><input type="number" min={1} max={3650} className={inputClass} value={itemDraft.durationDays} onChange={(event) => setItemDraft({ ...itemDraft, durationDays: event.target.value })} /></Field>
          <Field label="السبب" error={errors.reason?.[0]}><input className={inputClass} value={itemDraft.reason} onChange={(event) => { setItemDraft({ ...itemDraft, reason: event.target.value }); setCheckResult(null) }} /></Field>
          {canCheckContraindication ? (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <button
                type="button"
                onClick={runContraindicationCheck}
                disabled={submitting || !itemDraft.medicationId}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                فحص التعارض مع الحساسيات الموثقة
              </button>
              {checkResult ? (
                <div
                  className={`rounded-lg px-3 py-2 text-xs leading-5 ${
                    checkResult.resultCode === 'conflict'
                      ? 'bg-rose-100 text-red-800'
                      : checkResult.resultCode === 'unknown'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-teal-100 text-emerald-800'
                  }`}
                  role="status"
                >
                  <span className="font-bold">
                    {checkResult.resultCode === 'conflict'
                      ? 'تعارض موثق'
                      : checkResult.resultCode === 'unknown'
                        ? 'الفحص غير حاسم'
                        : 'لا يوجد تطابق مسجل'}
                    :
                  </span>{' '}
                  {checkResult.reason}
                </div>
              ) : null}
            </div>
          ) : null}
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitItem} disabled={submitting || checkResult?.resultCode === 'conflict'} className="rounded-lg bg-teal-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">إضافة</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'amend' ? (
        <FormDialog title="تصحيح أو إلغاء الوصفة" onClose={() => setDialog(null)}>
          {confirming ? (
            <ConfirmAction
              prompt="سيتم إنشاء نسخة معدلة وتبقى الوصفة الأصلية محفوظة. هل تريد المتابعة؟"
              confirmLabel="تأكيد التعديل"
              busy={submitting}
              onCancel={() => setConfirming(false)}
              onConfirm={confirmAmend}
            />
          ) : (
            <>
              <Field label="الإجراء">
                <select className={inputClass} value={amendDraft.action} onChange={(event) => setAmendDraft({ ...amendDraft, action: event.target.value as AmendDraft['action'] })}>
                  <option value="correct">نسخة مصححة</option>
                  <option value="void">إلغاء</option>
                  <option value="complete">إكمال</option>
                  <option value="discontinue">إيقاف</option>
                </select>
              </Field>
              <Field label="السبب" error={errors.reason?.[0]}><input className={inputClass} value={amendDraft.reason} onChange={(event) => setAmendDraft({ ...amendDraft, reason: event.target.value })} /></Field>
              <p className="text-[11px] text-slate-500">الوصفة الأصلية تبقى محفوظة دون تعديل.</p>
              <FormErrors errors={errors} />
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={requestAmend} className="rounded-lg bg-slate-900 px-4 py-2 text-xs text-white">متابعة</button></div>
            </>
          )}
        </FormDialog>
      ) : null}

      {dialog === 'lab' ? (
        <FormDialog title="طلب تحليل جديد" onClose={() => setDialog(null)}>
          <Field label="اسم الفحص" error={errors.testName?.[0]}><input className={inputClass} value={labDraft.testName} onChange={(event) => setLabDraft({ ...labDraft, testName: event.target.value })} /></Field>
          <Field label="الأولوية">
            <select className={inputClass} value={labDraft.priorityCode} onChange={(event) => setLabDraft({ ...labDraft, priorityCode: event.target.value as LabDraft['priorityCode'] })}>
              <option value="routine">عادي</option>
              <option value="urgent">عاجل</option>
              <option value="stat">فوري</option>
            </select>
          </Field>
          <Field label="سبب الطلب" error={errors.reason?.[0]}><input className={inputClass} value={labDraft.reason} onChange={(event) => setLabDraft({ ...labDraft, reason: event.target.value })} /></Field>
          <p className="text-[11px] text-slate-500">لا تُسجَّل نتائج التحاليل في هذه المرحلة، فقط حالة الطلب.</p>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitLab} disabled={submitting} className="rounded-lg bg-sky-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">إرسال</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'labStatus' ? (
        <FormDialog title="تحديث حالة طلب التحليل" onClose={() => setDialog(null)}>
          <Field label="الحالة">
            <select className={inputClass} value={labStatusDraft.status} onChange={(event) => setLabStatusDraft({ ...labStatusDraft, status: event.target.value as LabStatusDraft['status'] })}>
              <option value="in_progress">قيد التنفيذ</option>
              <option value="completed">مكتمل</option>
              <option value="cancelled">ملغي</option>
            </select>
          </Field>
          <Field label="السبب" error={errors.reason?.[0]}><input className={inputClass} value={labStatusDraft.reason} onChange={(event) => setLabStatusDraft({ ...labStatusDraft, reason: event.target.value })} /></Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitLabStatus} disabled={submitting} className="rounded-lg bg-slate-900 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">تحديث</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'allergy' ? (
        <FormDialog title={targetId ? 'تصحيح حساسية مسجلة' : 'تسجيل حساسية'} onClose={() => setDialog(null)}>
          <Field label="المادة المسببة للحساسية" error={errors.substance?.[0]}>
            <input className={inputClass} value={allergyDraft.substance} onChange={(event) => setAllergyDraft({ ...allergyDraft, substance: event.target.value })} />
          </Field>
          <Field label="رد الفعل (اختياري)" error={errors.reaction?.[0]}>
            <input className={inputClass} value={allergyDraft.reaction} onChange={(event) => setAllergyDraft({ ...allergyDraft, reaction: event.target.value })} />
          </Field>
          <Field label="الشدة">
            <select className={inputClass} value={allergyDraft.severityCode} onChange={(event) => setAllergyDraft({ ...allergyDraft, severityCode: event.target.value as AllergyDraft['severityCode'] })}>
              <option value="mild">خفيفة</option>
              <option value="moderate">متوسطة</option>
              <option value="severe">شديدة</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={allergyDraft.criticalFlag} onChange={(event) => setAllergyDraft({ ...allergyDraft, criticalFlag: event.target.checked })} />
            حساسية حرجة
          </label>
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={allergyDraft.reason} onChange={(event) => setAllergyDraft({ ...allergyDraft, reason: event.target.value })} />
          </Field>
          {targetId ? <p className="text-[11px] text-slate-500">سيتم إنشاء نسخة جديدة دون تعديل السجل الأصلي.</p> : null}
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitAllergy} disabled={submitting} className="rounded-lg bg-teal-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">حفظ الحساسية</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'verifyAllergy' ? (
        <FormDialog title="توثيق الحساسية" onClose={() => setDialog(null)}>
          <Field label="سبب التوثيق" error={errors.reason?.[0]}>
            <input className={inputClass} value={signReason} onChange={(event) => setSignReason(event.target.value)} />
          </Field>
          <p className="text-[11px] text-slate-500">
            سيُسجَّل الموثّق ووقت التوثيق على الخادم بعد التحقق من الجلسة الحديثة والصلاحية.
          </p>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitAllergyVerification} disabled={submitting} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">توثيق</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'observation' ? (
        <FormDialog title="تسجيل قياس سريري" onClose={() => setDialog(null)}>
          <Field label="رمز القياس" error={errors.code?.[0]}>
            <input className={inputClass} dir="ltr" placeholder="systolic_bp" value={observationDraft.code} onChange={(event) => setObservationDraft({ ...observationDraft, code: event.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="القيمة" error={errors.value?.[0]}>
              <input className={inputClass} dir="ltr" value={observationDraft.value} onChange={(event) => setObservationDraft({ ...observationDraft, value: event.target.value })} />
            </Field>
            <Field label="الوحدة" error={errors.unit?.[0]}>
              <input className={inputClass} dir="ltr" value={observationDraft.unit} onChange={(event) => setObservationDraft({ ...observationDraft, unit: event.target.value })} />
            </Field>
          </div>
          <Field label="مصدر القياس">
            <select className={inputClass} value={observationDraft.sourceCode} onChange={(event) => setObservationDraft({ ...observationDraft, sourceCode: event.target.value as ObservationDraft['sourceCode'] })}>
              <option value="real">قياس حقيقي مسجّل</option>
              <option value="demo">قيمة عرض تجريبي</option>
            </select>
          </Field>
          {observationDraft.sourceCode === 'demo' ? (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              سيُعرض هذا السجل بوضوح كقيمة عرض تجريبي ولن يُعامل كقياس حقيقي.
            </p>
          ) : null}
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={observationDraft.reason} onChange={(event) => setObservationDraft({ ...observationDraft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitObservation} disabled={submitting} className="rounded-lg bg-sky-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">حفظ القياس</button></div>
        </FormDialog>
      ) : null}

      {dialog === 'document' ? (
        <FormDialog title="ربط مستند ببيانات وصفية فقط" onClose={() => setDialog(null)}>
          <Field label="عنوان المستند" error={errors.title?.[0]}>
            <input className={inputClass} value={documentDraft.title} onChange={(event) => setDocumentDraft({ ...documentDraft, title: event.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="حاوية التخزين" error={errors.storageBucket?.[0]}>
              <input className={inputClass} dir="ltr" value={documentDraft.storageBucket} onChange={(event) => setDocumentDraft({ ...documentDraft, storageBucket: event.target.value })} />
            </Field>
            <Field label="مفتاح التخزين" error={errors.storageKey?.[0]}>
              <input className={inputClass} dir="ltr" value={documentDraft.storageKey} onChange={(event) => setDocumentDraft({ ...documentDraft, storageKey: event.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="نوع الملف" error={errors.mimeType?.[0]}>
              <input className={inputClass} dir="ltr" value={documentDraft.mimeType} onChange={(event) => setDocumentDraft({ ...documentDraft, mimeType: event.target.value })} />
            </Field>
            <Field label="الحجم بالبايت" error={errors.sizeBytes?.[0]}>
              <input className={inputClass} dir="ltr" inputMode="numeric" value={documentDraft.sizeBytes} onChange={(event) => setDocumentDraft({ ...documentDraft, sizeBytes: event.target.value })} />
            </Field>
          </div>
          <Field label="بصمة SHA-256" error={errors.checksumSha256?.[0]}>
            <input className={inputClass} dir="ltr" value={documentDraft.checksumSha256} onChange={(event) => setDocumentDraft({ ...documentDraft, checksumSha256: event.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="التصنيف">
              <select className={inputClass} value={documentDraft.categoryCode} onChange={(event) => setDocumentDraft({ ...documentDraft, categoryCode: event.target.value as DocumentDraft['categoryCode'] })}>
                <option value="lab_report">تقرير تحليل</option>
                <option value="imaging">صورة طبية</option>
                <option value="referral">إحالة</option>
                <option value="discharge_summary">ملخص خروج</option>
                <option value="consent">موافقة</option>
                <option value="other">أخرى</option>
              </select>
            </Field>
            <Field label="تاريخ المستند" error={errors.documentDate?.[0]}>
              <input className={inputClass} type="date" value={documentDraft.documentDate} onChange={(event) => setDocumentDraft({ ...documentDraft, documentDate: event.target.value })} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={documentDraft.isConfidential} onChange={(event) => setDocumentDraft({ ...documentDraft, isConfidential: event.target.checked })} />
            مستند سري
          </label>
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={documentDraft.reason} onChange={(event) => setDocumentDraft({ ...documentDraft, reason: event.target.value })} />
          </Field>
          <p className="text-[11px] text-slate-500">لا يتم رفع محتوى الملف؛ تُربط البيانات الوصفية فقط ولا يتوفر رابط تنزيل.</p>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button><button type="button" onClick={submitDocument} disabled={submitting} className="rounded-lg bg-slate-900 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">ربط المستند</button></div>
        </FormDialog>
      ) : null}

      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
    </AppShell>
  )
}

/**
 * Changing patient or `?encounter=` remounts the inner page. This guarantees no
 * draft, dialog, or encounter selection survives navigation or a reload.
 */
export function PatientFilePage(props: PatientFilePageProps) {
  const identity = `${props.patientMrn ?? ''}|${props.encounterId ?? ''}`
  return <PatientFilePageInner key={identity} {...props} />
}
