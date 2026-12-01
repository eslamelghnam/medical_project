import { useMemo, useState } from 'react'
import type { Navigate } from '../appRoutes'
import { useAuth } from '../auth/useAuth'
import {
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
  type ClinicalLabOrder,
  type ClinicalLabResult,
  type ClinicalPatient,
} from '../lib/clinicalApi'
import { labResultFormSchema, labStatusFormSchema, verifyLabResultFormSchema } from '../schemas/clinical'

type StatusDraft = { status: 'in_progress' | 'completed' | 'cancelled'; reason: string }
type ResultDraft = {
  patientId: string
  labOrderId: string
  valueText: string
  testCode: string
  unit: string
  referenceRange: string
  flagCode: 'normal' | 'abnormal' | 'critical'
  supersedesId: string
}
type VerifyDraft = { reason: string }

const blankResult: ResultDraft = {
  patientId: '',
  labOrderId: '',
  valueText: '',
  testCode: '',
  unit: '',
  referenceRange: '',
  flagCode: 'normal',
  supersedesId: '',
}

function errorsFrom(error: unknown): Record<string, string[]> {
  return error instanceof ApiError ? error.fieldErrors : {}
}

export function LabsPage({ navigate }: { navigate?: Navigate }) {
  const { me } = useAuth()
  const canChange = useClinicalPermission('tenant.labs.order')
  const canRecord = useClinicalPermission('tenant.labs.record')
  const canVerify = useClinicalPermission('tenant.labs.verify')
  const [status, setStatus] = useState('')
  const [resultStatus, setResultStatus] = useState('')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [announcement, setAnnouncement] = useState('')
  const [dialog, setDialog] = useState<'status' | 'result' | 'verifyResult' | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [draft, setDraft] = useState<StatusDraft>({ status: 'in_progress', reason: '' })
  const [resultDraft, setResultDraft] = useState<ResultDraft>(blankResult)
  const [verifyDraft, setVerifyDraft] = useState<VerifyDraft>({ reason: '' })
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [submitError, setSubmitError] = useState('')
  const { submitting, runSubmit } = useSubmitLock()

  const go: Navigate = (route, params) => navigate?.(route, params)
  const notify = (message: string) => setAnnouncement(message)
  const reload = () => setRevision((value) => value + 1)
  const resource = usePlatformResource(
    () => clinicalApi.listLabOrders({ page, pageSize: 10, status, sort: 'created' }).then(ensureList<ClinicalLabOrder>),
    `labs:${status}:${page}:${revision}`,
  )
  const patients = usePlatformResource(
    () => clinicalApi.listPatients({ pageSize: 100, sort: 'created' }).then(ensureList<ClinicalPatient>),
    'patients-for-labs',
  )
  const resultsResource = usePlatformResource(
    () => clinicalApi.listLabResults({ page: 1, pageSize: 50, status: resultStatus, sort: 'created' }).then(ensureList<ClinicalLabResult>),
    `lab-results:${resultStatus}:${revision}`,
  )
  const patientNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const patient of patients.state.data?.items ?? []) map.set(patient.id, patient.fullName)
    return map
  }, [patients.state.data])

  const submit = () => {
    const parsed = labStatusFormSchema.safeParse(draft)
    if (!parsed.success || !target) {
      if (!parsed.success) setErrors({ reason: parsed.error.issues.map((issue) => issue.message) })
      return
    }
    void runSubmit(async () => {
      try {
        await clinicalApi.changeLabOrderStatus(target, parsed.data.status, parsed.data.reason)
        setDialog(null)
        notify('تم تحديث حالة طلب التحليل.')
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر تحديث الحالة.')
        setErrors(errorsFrom(error))
      }
    })
  }

  const openResult = (order: { id: string; patientId: string }, supersedesId = '') => {
    setResultDraft({
      ...blankResult,
      patientId: order.patientId,
      labOrderId: order.id,
      supersedesId,
    })
    setTarget(order.id)
    setSubmitError('')
    setErrors({})
    setDialog('result')
  }

  const submitResult = () => {
    const parsed = labResultFormSchema.safeParse(resultDraft)
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path[0] ?? 'form', [issue.message]])))
      return
    }
    const value = parsed.data
    void runSubmit(async () => {
      try {
        await clinicalApi.createLabResult({
          patientId: value.patientId,
          labOrderId: value.labOrderId,
          valueText: value.valueText,
          ...(value.testCode ? { testCode: value.testCode } : {}),
          ...(value.unit ? { unit: value.unit } : {}),
          ...(value.referenceRange ? { referenceRange: value.referenceRange } : {}),
          flagCode: value.flagCode,
          ...(value.supersedesId ? { supersedesId: value.supersedesId } : {}),
        })
        setDialog(null)
        setResultDraft(blankResult)
        notify(value.supersedesId ? 'تم تسجيل نسخة تصحيحية للنتيجة.' : 'تم تسجيل نتيجة التحليل.')
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر تسجيل نتيجة التحليل.')
        setErrors(errorsFrom(error))
      }
    })
  }

  const openVerify = (result: ClinicalLabResult) => {
    setTarget(result.id)
    setVerifyDraft({ reason: '' })
    setSubmitError('')
    setErrors({})
    setDialog('verifyResult')
  }

  const submitVerify = () => {
    const parsed = verifyLabResultFormSchema.safeParse(verifyDraft)
    if (!parsed.success || !target) {
      if (!parsed.success) setErrors({ reason: parsed.error.issues.map((issue) => issue.message) })
      return
    }
    void runSubmit(async () => {
      try {
        await clinicalApi.verifyLabResult(target, parsed.data.reason)
        setDialog(null)
        notify('تم توثيق نتيجة التحليل.')
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر توثيق النتيجة.')
        setErrors(errorsFrom(error))
      }
    })
  }

  const rows = resource.state.data?.items ?? []
  const results = resultsResource.state.data?.items ?? []
  const ordersById = new Map(rows.map((order) => [order.id, order]))

  return (
    <AppShell
      active="labs"
      navigate={go}
      onAction={notify}
      breadcrumb="المختبر والفحوصات"
      contentClassName="bg-slate-50"
      navVariant="doctor"
      userFullName={me?.user.fullName}
      userRole={me?.memberships[0]?.roleName}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div>
            <h1 className="text-xl font-bold text-slate-900">طلبات التحاليل</h1>
            <p className="mt-1 text-xs text-slate-500">تتبّع الطلبات، تسجيل النتائج، وتوثيقها. لا تُعدل النتائج الموثقة؛ التصحيح يتم بنسخة جديدة.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className={inputClass} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}>
              <option value="">كل الحالات</option>
              {['ordered', 'in_progress', 'completed', 'cancelled'].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
            <button type="button" onClick={reload} disabled={submitting} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-60">تحديث</button>
          </div>
        </div>

        {submitError ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{submitError}</p> : null}
        {resource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل الطلبات..." /> : null}
        {resource.state.status === 'error' ? <ErrorState message={resource.state.error} onRetry={resource.reload} /> : null}
        {resource.state.status === 'ready' && rows.length === 0 ? <EmptyState message="لا توجد طلبات تحليل مطابقة." /> : null}

        {resource.state.status === 'ready' && rows.length > 0 ? (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[680px] text-right text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3">المريض</th>
                  <th className="px-4 py-3">الفحص</th>
                  <th className="px-4 py-3">الأولوية</th>
                  <th className="px-4 py-3">التاريخ</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((order: ClinicalLabOrder) => (
                  <tr key={order.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 text-xs font-semibold text-slate-800">{patientNames.get(order.patientId) ?? order.patientId}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{order.testName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{order.priorityCode}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr">{formatLocal(order.orderedAt)}</td>
                    <td className="px-4 py-3"><StatusBadge status={order.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="rounded-md border border-slate-300 px-2 py-1 text-[11px]" onClick={() => go('record', { patient: order.patientId, patientName: patientNames.get(order.patientId) ?? '' })}>
                          الملف
                        </button>
                        {canRecord && ['in_progress', 'completed'].includes(order.status) ? (
                          <button
                            type="button"
                            disabled={submitting}
                            className="rounded-md border border-teal-300 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() => openResult(order)}
                          >
                            تسجيل نتيجة
                          </button>
                        ) : null}
                        {canChange && ['ordered', 'in_progress'].includes(order.status) ? (
                          <button
                            type="button"
                            disabled={submitting}
                            className="rounded-md bg-slate-900 px-2 py-1 text-[11px] text-white disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() => { setTarget(order.id); setDraft({ status: order.status === 'ordered' ? 'in_progress' : 'completed', reason: '' }); setErrors({}); setDialog('status') }}
                          >
                            تحديث الحالة
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {canRecord || canVerify ? (
          <section className="space-y-3" aria-label="نتائج التحاليل">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div>
                <h2 className="text-base font-bold text-slate-900">نتائج التحاليل</h2>
                <p className="mt-1 text-[11px] leading-4 text-slate-500">
                  النتائج غير قابلة للتعديل المباشر؛ التوثيق يضيف توقيعاً، والتصحيح ينشئ نسخة مرتبطة.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={inputClass}
                  value={resultStatus}
                  onChange={(event) => { setResultStatus(event.target.value); resultsResource.reload() }}
                >
                  <option value="">كل النتائج</option>
                  <option value="preliminary">غير موثقة</option>
                  <option value="verified">موثقة</option>
                </select>
                <button type="button" onClick={resultsResource.reload} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">تحديث النتائج</button>
              </div>
            </div>
            {resultsResource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل النتائج..." /> : null}
            {resultsResource.state.status === 'error' ? <ErrorState message={resultsResource.state.error} onRetry={resultsResource.reload} /> : null}
            {resultsResource.state.status === 'ready' && results.length === 0 ? <EmptyState message="لا توجد نتائج تحليل مسجلة." /> : null}
            {resultsResource.state.status === 'ready' && results.length > 0 ? (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                <table className="w-full min-w-[760px] text-right text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600">
                    <tr>
                      <th className="px-4 py-3">المريض</th>
                      <th className="px-4 py-3">الفحص</th>
                      <th className="px-4 py-3">القيمة</th>
                      <th className="px-4 py-3">التصنيف</th>
                      <th className="px-4 py-3">الحالة</th>
                      <th className="px-4 py-3">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {results.map((result: ClinicalLabResult) => (
                      <tr key={result.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 text-xs font-semibold text-slate-800">{patientNames.get(result.patientId) ?? result.patientId}</td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {ordersById.get(result.labOrderId)?.testName ?? result.testCode ?? result.labOrderId}
                          {result.supersedesId ? <span className="mr-2 text-[10px] text-amber-700">نسخة تصحيحية</span> : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700" dir="ltr">{result.valueText} {result.unit ?? ''}</td>
                        <td className="px-4 py-3"><StatusBadge status={result.flagCode} /></td>
                        <td className="px-4 py-3"><StatusBadge status={result.status} /></td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2">
                            {canVerify && result.status === 'preliminary' ? (
                              <button type="button" className="rounded-md bg-slate-900 px-2 py-1 text-[11px] text-white" onClick={() => openVerify(result)}>توثيق</button>
                            ) : null}
                            {canRecord ? (
                              <button
                                type="button"
                                className="rounded-md border border-slate-300 px-2 py-1 text-[11px]"
                                onClick={() => openResult(
                                  ordersById.get(result.labOrderId) ?? { id: result.labOrderId, patientId: result.patientId },
                                  result.id,
                                )}
                              >
                                تصحيح بنسخة جديدة
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      {dialog === 'status' ? (
        <FormDialog title="تحديث حالة الطلب" onClose={() => setDialog(null)}>
          <Field label="الحالة">
            <select className={inputClass} value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as StatusDraft['status'] })}>
              {['in_progress', 'completed', 'cancelled'].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </Field>
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={draft.reason} onChange={(event) => setDraft({ ...draft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
            <button type="button" onClick={submit} disabled={submitting} className="rounded-lg bg-slate-900 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">تحديث</button>
          </div>
        </FormDialog>
      ) : null}

      {dialog === 'result' ? (
        <FormDialog title={resultDraft.supersedesId ? 'تسجيل نسخة تصحيحية' : 'تسجيل نتيجة تحليل'} onClose={() => setDialog(null)}>
          <Field label="المريض" error={errors.patientId?.[0]}>
            <select className={inputClass} value={resultDraft.patientId} onChange={(event) => setResultDraft({ ...resultDraft, patientId: event.target.value })}>
              <option value="">اختر المريض</option>
              {(patients.state.data?.items ?? []).map((patient) => (
                <option key={patient.id} value={patient.id}>{patient.fullName}</option>
              ))}
              {resultDraft.patientId && !(patients.state.data?.items ?? []).some((patient) => patient.id === resultDraft.patientId) ? (
                <option value={resultDraft.patientId}>{resultDraft.patientId}</option>
              ) : null}
            </select>
          </Field>
          <Field label="طلب التحليل" error={errors.labOrderId?.[0]}>
            <select className={inputClass} value={resultDraft.labOrderId} onChange={(event) => setResultDraft({ ...resultDraft, labOrderId: event.target.value })}>
              <option value="">اختر الطلب</option>
              {rows.map((order) => (
                <option key={order.id} value={order.id}>{patientNames.get(order.patientId) ?? order.patientId} — {order.testName}</option>
              ))}
              {resultDraft.labOrderId && !rows.some((order) => order.id === resultDraft.labOrderId) ? (
                <option value={resultDraft.labOrderId}>{resultDraft.labOrderId}</option>
              ) : null}
            </select>
          </Field>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="قيمة النتيجة" error={errors.valueText?.[0]}><input className={inputClass} value={resultDraft.valueText} onChange={(event) => setResultDraft({ ...resultDraft, valueText: event.target.value })} /></Field>
            <Field label="الوحدة" error={errors.unit?.[0]}><input className={inputClass} value={resultDraft.unit} onChange={(event) => setResultDraft({ ...resultDraft, unit: event.target.value })} /></Field>
            <Field label="رمز الفحص" error={errors.testCode?.[0]}><input className={inputClass} value={resultDraft.testCode} onChange={(event) => setResultDraft({ ...resultDraft, testCode: event.target.value })} /></Field>
            <Field label="المدى المرجعي" error={errors.referenceRange?.[0]}><input className={inputClass} value={resultDraft.referenceRange} onChange={(event) => setResultDraft({ ...resultDraft, referenceRange: event.target.value })} /></Field>
          </div>
          <Field label="التصنيف" error={errors.flagCode?.[0]}>
            <select className={inputClass} value={resultDraft.flagCode} onChange={(event) => setResultDraft({ ...resultDraft, flagCode: event.target.value as ResultDraft['flagCode'] })}>
              <option value="normal">طبيعي</option>
              <option value="abnormal">غير طبيعي</option>
              <option value="critical">حرج</option>
            </select>
          </Field>
          {resultDraft.supersedesId ? (
            <p className="rounded-lg bg-amber-50 p-3 text-[11px] leading-5 text-amber-900">
              سيتم إنشاء نتيجة جديدة مرتبطة بالنتيجة السابقة. لا يتم تعديل النتيجة الموثقة.
            </p>
          ) : null}
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
            <button type="button" onClick={submitResult} disabled={submitting} className="rounded-lg bg-teal-700 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">حفظ النتيجة</button>
          </div>
        </FormDialog>
      ) : null}

      {dialog === 'verifyResult' ? (
        <FormDialog title="توثيق نتيجة التحليل" onClose={() => setDialog(null)}>
          <p className="rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-700">
            التوثيق يضيف إسناد التوقيع إلى النتيجة ولا يعدّل محتواها.
          </p>
          <Field label="سبب التوثيق" error={errors.reason?.[0]}>
            <input className={inputClass} value={verifyDraft.reason} onChange={(event) => setVerifyDraft({ ...verifyDraft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
            <button type="button" onClick={submitVerify} disabled={submitting} className="rounded-lg bg-slate-900 px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60">توثيق</button>
          </div>
        </FormDialog>
      ) : null}

      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
    </AppShell>
  )
}
