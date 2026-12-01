import { useMemo, useState } from 'react'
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
  StatusBadge,
} from '../components/clinical/ClinicalUi'
import { formatLocal, inputClass } from '../components/clinical/clinicalUiUtils'
import { AppShell } from '../components/layout/AppShell'
import { useClinicalPermission } from '../hooks/useClinicalPermission'
import { usePlatformResource } from '../hooks/usePlatformResource'
import { useSubmitLock } from '../hooks/useSubmitLock'
import { ensureList } from '../lib/apiValidation'
import { ApiError } from '../lib/authApi'
import {
  clinicalApi,
  type ClinicalPatient,
  type ClinicalPrescription,
  type ContraindicationCheck,
} from '../lib/clinicalApi'
import { amendPrescriptionFormSchema, signFormSchema } from '../schemas/clinical'

type AmendDraft = { action: 'correct' | 'void' | 'discontinue' | 'complete'; reason: string }

function errorsFrom(error: unknown): Record<string, string[]> {
  return error instanceof ApiError ? error.fieldErrors : {}
}

export function PrescriptionsPage({ navigate }: { navigate?: Navigate }) {
  const { me } = useAuth()
  const canSign = useClinicalPermission('tenant.prescriptions.sign')
  const canAmend = useClinicalPermission('tenant.prescriptions.create')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [announcement, setAnnouncement] = useState('')
  const [dialog, setDialog] = useState<'sign' | 'amend' | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [amendDraft, setAmendDraft] = useState<AmendDraft>({ action: 'void', reason: '' })
  const [signReason, setSignReason] = useState('')
  const [checks, setChecks] = useState<ContraindicationCheck[]>([])
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [submitError, setSubmitError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const { submitting, runSubmit } = useSubmitLock()

  const go: Navigate = (route, params) => navigate?.(route, params)
  const notify = (message: string) => setAnnouncement(message)
  const reload = () => setRevision((value) => value + 1)
  const resource = usePlatformResource(
    () => clinicalApi.listPrescriptions({ page, pageSize: 10, status, sort: 'created' }).then(ensureList<ClinicalPrescription>),
    `prescriptions:${status}:${page}:${revision}`,
  )
  const patients = usePlatformResource(
    () => clinicalApi.listPatients({ pageSize: 100, sort: 'created' }).then(ensureList<ClinicalPatient>),
    'patients-for-prescriptions',
  )
  const patientNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const patient of patients.state.data?.items ?? []) map.set(patient.id, patient.fullName)
    return map
  }, [patients.state.data])

  const open = (name: 'sign' | 'amend', id: string) => {
    setDialog(name)
    setTarget(id)
    setConfirming(false)
    setErrors({})
    setSubmitError('')
    setChecks([])
  }

  const requestSign = async () => {
    const parsed = signFormSchema.safeParse({ reason: signReason })
    if (!parsed.success || !target) {
      if (!parsed.success) setErrors({ reason: parsed.error.issues.map((issue) => issue.message) })
      return
    }
    try {
      const result = await clinicalApi.listContraindicationChecks(target)
      setChecks(result.items)
      const conflict = result.items.find((item) => item.resultCode === 'conflict')
      if (conflict) {
        setSubmitError(conflict.reason)
        setConfirming(false)
        return
      }
      setSubmitError('')
      setConfirming(true)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'تعذر قراءة فحوصات التعارض قبل التوقيع.')
    }
  }

  const confirmSign = () => {
    if (!target) return
    void runSubmit(async () => {
      try {
        await clinicalApi.signPrescription(target, signReason.trim())
        setDialog(null)
        notify('تم توقيع الوصفة.')
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر توقيع الوصفة.')
        setErrors(errorsFrom(error))
      }
    })
  }

  const requestAmend = () => {
    const parsed = amendPrescriptionFormSchema.safeParse(amendDraft)
    if (!parsed.success || !target) {
      if (!parsed.success) setErrors({ reason: parsed.error.issues.map((issue) => issue.message) })
      return
    }
    setConfirming(true)
  }

  const confirmAmend = () => {
    if (!target) return
    void runSubmit(async () => {
      try {
        await clinicalApi.amendPrescription(target, amendDraft)
        setDialog(null)
        notify(
          amendDraft.action === 'void'
            ? 'تم إلغاء الوصفة بنسخة معدلة دون تغيير الأصل.'
            : 'تم إنشاء نسخة معدلة دون تغيير الوصفة الأصلية.',
        )
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر تعديل الوصفة.')
        setErrors(errorsFrom(error))
      }
    })
  }

  const rows = resource.state.data?.items ?? []

  return (
    <AppShell
      active="prescriptions"
      navigate={go}
      onAction={notify}
      breadcrumb="الروشتات والأدوية"
      contentClassName="bg-slate-50"
      navVariant="doctor"
      userFullName={me?.user.fullName}
      userRole={me?.memberships[0]?.roleName}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div>
            <h1 className="text-xl font-bold text-slate-900">الوصفات الطبية</h1>
            <p className="mt-1 text-xs text-slate-500">الوصفات الموقعة غير قابلة للتعديل المباشر؛ التصحيح يتم كنسخة جديدة.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className={inputClass} dir="rtl" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}>
              <option value="">كل الحالات</option>
              {['draft', 'active', 'completed', 'discontinued', 'void'].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
            <button type="button" onClick={reload} disabled={submitting} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-60">تحديث</button>
          </div>
        </div>

        {submitError ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{submitError}</p> : null}
        {resource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل الوصفات..." /> : null}
        {resource.state.status === 'error' ? <ErrorState message={resource.state.error} onRetry={resource.reload} /> : null}
        {resource.state.status === 'ready' && rows.length === 0 ? <EmptyState message="لا توجد وصفات مطابقة." /> : null}

        {resource.state.status === 'ready' && rows.length > 0 ? (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[700px] text-right text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3">المريض</th>
                  <th className="px-4 py-3">التاريخ</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">الأدوية</th>
                  <th className="px-4 py-3">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((prescription: ClinicalPrescription) => (
                  <tr key={prescription.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 text-xs font-semibold text-slate-800">{patientNames.get(prescription.patientId) ?? prescription.patientId}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr">{formatLocal(prescription.prescribedAt)}</td>
                    <td className="px-4 py-3"><StatusBadge status={prescription.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-600">{prescription.items?.length ?? 0}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="rounded-md border border-slate-300 px-2 py-1 text-[11px]" onClick={() => go('record', { patient: prescription.patientId, patientName: patientNames.get(prescription.patientId) ?? '' })}>
                          الملف
                        </button>
                        {canSign && prescription.status === 'draft' ? (
                          <button type="button" className="rounded-md bg-emerald-700 px-2 py-1 text-[11px] text-white" onClick={() => open('sign', prescription.id)}>توقيع</button>
                        ) : null}
                        {canAmend && prescription.status !== 'draft' && !prescription.amendsPrescriptionId ? (
                          <button type="button" className="rounded-md bg-slate-900 px-2 py-1 text-[11px] text-white" onClick={() => open('amend', prescription.id)}>تصحيح</button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {dialog === 'sign' ? (
        <FormDialog title="توقيع الوصفة" onClose={() => setDialog(null)}>
          {confirming ? (
            <ConfirmAction
              prompt="بعد التوقيع لا يمكن تعديل الوصفة مباشرة. هل تريد المتابعة؟"
              confirmLabel="تأكيد التوقيع"
              busy={submitting}
              onCancel={() => setConfirming(false)}
              onConfirm={confirmSign}
            />
          ) : (
            <>
              <Field label="سبب التوقيع" error={errors.reason?.[0]}>
                <input
                  className={inputClass}
                  value={signReason}
                  placeholder="اكتب سبباً حقيقياً للتوقيع"
                  onChange={(event) => setSignReason(event.target.value)}
                />
              </Field>
              {checks.length > 0 ? (
                <div className="rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-700">
                  <p className="font-semibold text-slate-900">نتائج فحص التعارض المسجلة:</p>
                  <ul className="mt-1 space-y-1">
                    {checks.slice(0, 5).map((item) => (
                      <li key={item.checkId}>
                        {item.medicationName}: {item.resultCode === 'conflict' ? 'تعارض' : item.resultCode === 'unknown' ? 'غير حاسم' : 'لا يوجد تطابق'}
                      </li>
                    ))}
                  </ul>
                  {checks.some((item) => item.resultCode === 'unknown') ? (
                    <p className="mt-1 text-amber-800">النتائج غير الحاسمة ليست تأكيداً للسلامة.</p>
                  ) : null}
                </div>
              ) : null}
              <FormErrors errors={errors} />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
                <button type="button" onClick={requestSign} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs text-white">متابعة</button>
              </div>
            </>
          )}
        </FormDialog>
      ) : null}

      {dialog === 'amend' ? (
        <FormDialog title="إصدار نسخة معدلة" onClose={() => setDialog(null)}>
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
              <Field label="السبب" error={errors.reason?.[0]}>
                <input className={inputClass} value={amendDraft.reason} onChange={(event) => setAmendDraft({ ...amendDraft, reason: event.target.value })} />
              </Field>
              <p className="text-[11px] text-slate-500">سيتم حفظ النسخة الأصلية دون تعديل.</p>
              <FormErrors errors={errors} />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
                <button type="button" onClick={requestAmend} className="rounded-lg bg-slate-900 px-4 py-2 text-xs text-white">متابعة</button>
              </div>
            </>
          )}
        </FormDialog>
      ) : null}

      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
    </AppShell>
  )
}
