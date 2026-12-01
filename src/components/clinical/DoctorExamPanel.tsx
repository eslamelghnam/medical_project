import { useState } from 'react'
import { useClinicalPermission } from '../../hooks/useClinicalPermission'
import { usePlatformResource } from '../../hooks/usePlatformResource'
import { useSubmitLock } from '../../hooks/useSubmitLock'
import { ApiError } from '../../lib/authApi'
import { clinicalApi, observationSourceLabel, type ClinicalList, type ClinicalEncounter, type ClinicalObservation } from '../../lib/clinicalApi'
import { observationFormSchema } from '../../schemas/clinical'
import { formatLocal, inputClass } from './clinicalUiUtils'
import { EmptyState, ErrorState, Field, FormErrors, LoadingState, SectionCard } from './ClinicalUi'

type ObservationDraft = { code: string; value: string; unit: string; sourceCode: 'real' | 'demo'; reason: string }

const blankDraft: ObservationDraft = { code: '', value: '', unit: '', sourceCode: 'real', reason: '' }

function errorsFrom(error: unknown): Record<string, string[]> {
  return error instanceof ApiError ? error.fieldErrors : {}
}

function messageFrom(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/** Doctor dashboard panel for recording explicitly labeled observations on owned encounters. */
export function DoctorExamPanel({ onAction }: { onAction?: (message: string) => void }) {
  const canRecord = useClinicalPermission('tenant.vitals.record')
  const { submitting, runSubmit } = useSubmitLock()
  const [revision, setRevision] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const [draft, setDraft] = useState<ObservationDraft>(blankDraft)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [submitError, setSubmitError] = useState('')

  const encountersResource = usePlatformResource<ClinicalList<ClinicalEncounter>>(
    () => clinicalApi.listEncounters({ status: 'in_progress', pageSize: 50 }),
    `exam-encounters:${revision}`,
    canRecord,
  )

  const encounters = Array.isArray(encountersResource.state.data?.items) ? encountersResource.state.data!.items : []
  const selected = selectedId ? encounters.find((item) => item.id === selectedId) ?? null : null
  const activeEncounter = selected ?? encounters.find((item) => item.status === 'in_progress') ?? null

  const observationsResource = usePlatformResource<ClinicalList<ClinicalObservation>>(
    () =>
      activeEncounter
        ? clinicalApi.listObservations(activeEncounter.patientId, {
            encounterId: activeEncounter.id,
            pageSize: 20,
          })
        : Promise.resolve({ items: [], total: 0, page: 1, pageSize: 20 }),
    `exam-observations:${activeEncounter?.id ?? 'none'}:${revision}`,
    canRecord && Boolean(activeEncounter),
  )

  if (!canRecord) return null

  const observations = Array.isArray(observationsResource.state.data?.items) ? observationsResource.state.data!.items : []

  const submit = () => {
    const parsed = observationFormSchema.safeParse(draft)
    if (!parsed.success) {
      const next: Record<string, string[]> = {}
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form')
        next[field] = [...(next[field] ?? []), issue.message]
      }
      setErrors(next)
      return
    }
    if (!activeEncounter) {
      setSubmitError('لا يمكن تسجيل قياس بدون زيارة طبية محددة وصالحة للمريض الحالي.')
      return
    }
    const value = parsed.data
    void runSubmit(async () => {
      try {
        await clinicalApi.createObservation({
          patientId: activeEncounter.patientId,
          encounterId: activeEncounter.id,
          code: value.code,
          value: value.value,
          unit: value.unit || undefined,
          sourceCode: value.sourceCode,
          reason: value.reason,
        })
        setDraft(blankDraft)
        setErrors({})
        setSubmitError('')
        setRevision((current) => current + 1)
        onAction?.('تم تسجيل القياس مع تحديد مصدره بوضوح.')
      } catch (error) {
        setSubmitError(messageFrom(error, 'تعذر تسجيل القياس.'))
        setErrors(errorsFrom(error))
      }
    })
  }

  return (
    <SectionCard title="لوحة الفحص السريري">
      {encountersResource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل الزيارات الطبية..." /> : null}
      {encountersResource.state.status === 'error' ? (
        <ErrorState message={encountersResource.state.error} onRetry={encountersResource.reload} />
      ) : null}
      {encountersResource.state.status === 'ready' && encounters.length === 0 ? (
        <EmptyState message="لا توجد زيارات قيد الفحص متاحة لك." />
      ) : null}

      {activeEncounter ? (
        <div className="flex flex-col gap-3">
          <Field label="الزيارة الطبية">
            <select
              className={inputClass}
              value={activeEncounter.id}
              onChange={(event) => {
                setSelectedId(event.target.value)
                setErrors({})
                setSubmitError('')
              }}
            >
              {encounters.map((encounter) => (
                <option key={encounter.id} value={encounter.id}>
                  {formatLocal(encounter.startedAt)} — {encounter.patientId}
                </option>
              ))}
            </select>
          </Field>

          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            تُسجَّل القياسات على الزيارة المحددة فقط، ويتحقق الخادم من ملكية الطبيب للزيارة.
          </p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="رمز القياس" error={errors.code?.[0]}>
              <input className={inputClass} dir="ltr" placeholder="systolic_bp" value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value })} />
            </Field>
            <Field label="القيمة" error={errors.value?.[0]}>
              <input className={inputClass} dir="ltr" value={draft.value} onChange={(event) => setDraft({ ...draft, value: event.target.value })} />
            </Field>
            <Field label="الوحدة" error={errors.unit?.[0]}>
              <input className={inputClass} dir="ltr" value={draft.unit} onChange={(event) => setDraft({ ...draft, unit: event.target.value })} />
            </Field>
            <Field label="مصدر القياس">
              <select className={inputClass} value={draft.sourceCode} onChange={(event) => setDraft({ ...draft, sourceCode: event.target.value as ObservationDraft['sourceCode'] })}>
                <option value="real">قياس حقيقي مسجّل</option>
                <option value="demo">قيمة عرض تجريبي</option>
              </select>
            </Field>
          </div>
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={draft.reason} onChange={(event) => setDraft({ ...draft, reason: event.target.value })} />
          </Field>

          {draft.sourceCode === 'demo' ? (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              سيُعرض هذا السجل بوضوح كقيمة عرض تجريبي ولن يُعامل كقياس حقيقي.
            </p>
          ) : null}
          {submitError ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">{submitError}</p> : null}
          <FormErrors errors={errors} />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={submit}
              className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              حفظ القياس
            </button>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <h3 className="mb-2 text-xs font-bold text-slate-700">أحدث القياسات على هذه الزيارة</h3>
            {observationsResource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل القياسات..." /> : null}
            {observationsResource.state.status === 'error' ? (
              <ErrorState message={observationsResource.state.error} onRetry={observationsResource.reload} />
            ) : null}
            {observationsResource.state.status === 'ready' && observations.length === 0 ? (
              <EmptyState message="لا توجد قياسات مسجلة على هذه الزيارة." />
            ) : null}
            {observations.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {observations.map((observation) => (
                  <li key={observation.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs">
                    <span className="font-mono" dir="ltr">{observation.code}</span>
                    <span>{observation.value} {observation.unit ?? ''}</span>
                    <span className={observation.isDemo ? 'text-amber-700' : 'text-emerald-700'}>
                      {observationSourceLabel(observation.sourceCode)}
                    </span>
                    <span className="text-[10px] text-slate-500" dir="ltr">{formatLocal(observation.recordedAt)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </SectionCard>
  )
}
