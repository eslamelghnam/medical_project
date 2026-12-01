import { useState } from 'react'
import type { Navigate } from '../../appRoutes'
import { useClinicalPermission } from '../../hooks/useClinicalPermission'
import { usePlatformResource } from '../../hooks/usePlatformResource'
import { useSubmitLock } from '../../hooks/useSubmitLock'
import { ensureList } from '../../lib/apiValidation'
import { ApiError } from '../../lib/authApi'
import { clinicApi, type Doctor } from '../../lib/clinicApi'
import { clinicalApi, type ClinicalAppointment, type ClinicalPatient } from '../../lib/clinicalApi'
import { tenantToday } from '../../lib/dateTime'
import { createAppointmentFormSchema } from '../../schemas/clinical'
import { EmptyState, ErrorState, Field, FormDialog, FormErrors, LoadingState, StatusBadge } from './ClinicalUi'
import { formatLocal, inputClass } from './clinicalUiUtils'

type Mode = 'doctor' | 'reception'

type BookingDraft = {
  patientId: string
  doctorId: string
  startAt: string
  durationMinutes: string
  reason: string
}

const emptyBooking: BookingDraft = { patientId: '', doctorId: '', startAt: '', durationMinutes: '30', reason: '' }

function errorsFrom(error: unknown): Record<string, string[]> {
  return error instanceof ApiError ? error.fieldErrors : {}
}

export function AppointmentsWorkspace({
  mode,
  navigate,
  onAction,
}: {
  mode: Mode
  navigate?: Navigate
  onAction: (message: string) => void
}) {
  const [manualDate, setManualDate] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [booking, setBooking] = useState(false)
  const [draft, setDraft] = useState<BookingDraft>(emptyBooking)
  const [statusDraft, setStatusDraft] = useState<{ id: string; status: string; reason: string } | null>(null)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [submitError, setSubmitError] = useState('')
  const { submitting, runSubmit } = useSubmitLock()

  const canCreate = useClinicalPermission('tenant.appointments.create')
  const canManage = useClinicalPermission(['tenant.appointments.update', 'tenant.queue.manage'])
  const canCreateEncounter = useClinicalPermission('tenant.encounters.create')
  const settings = usePlatformResource(() => clinicApi.getSettings(), 'appointments-clinic-settings')
  const tenantTimezone = settings.state.data?.profile.timezone ?? null
  const date = manualDate ?? tenantToday(tenantTimezone)

  const resource = usePlatformResource(
    () => clinicalApi.listAppointments({ date, pageSize: 50, sort: 'created' }).then(ensureList<ClinicalAppointment>),
    `${mode}:${date}:${revision}`,
  )
  const patients = usePlatformResource(
    () => clinicalApi.listPatients({ pageSize: 100, sort: 'created' }).then(ensureList<ClinicalPatient>),
    `patients:${revision}`,
    canCreate,
  )
  const doctors = usePlatformResource(
    () => clinicApi.listDoctors({ pageSize: 50 }).then(ensureList<Doctor>),
    'doctors',
    canCreate,
  )
  const rows = resource.state.data?.items ?? []
  const counts = resource.state.data?.counts ?? {}

  const reload = () => setRevision((value) => value + 1)

  const changeStatus = (id: string, status: string, reason: string) => {
    void runSubmit(async () => {
      setSubmitError('')
      try {
        await clinicalApi.changeAppointmentStatus(id, status, reason)
        onAction(`تم تحديث حالة الموعد إلى ${status}.`)
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر تحديث حالة الموعد.')
      }
    })
  }

  const submitStatusChange = () => {
    if (!statusDraft) return
    if (statusDraft.reason.trim().length < 8) {
      setSubmitError('أدخل سبباً واضحاً من 8 أحرف على الأقل.')
      return
    }
    changeStatus(statusDraft.id, statusDraft.status, statusDraft.reason.trim())
    setStatusDraft(null)
  }

  const checkIn = (item: ClinicalAppointment) => {
    void runSubmit(async () => {
      setSubmitError('')
      try {
        const updated = await clinicalApi.checkInAppointment(item.id, 'Check-in from queue')
        onAction(`تم تسجيل وصول المريض برقم ${updated.queueNumber ?? '—'}.`)
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر تسجيل الوصول.')
      }
    })
  }

  const startEncounter = (item: ClinicalAppointment) => {
    void runSubmit(async () => {
      setSubmitError('')
      try {
        const encounter = await clinicalApi.createEncounter({
          patientId: item.patientId,
          appointmentId: item.id,
          reason: `Encounter from appointment ${item.id}`,
        })
        onAction('تم بدء الزيارة الطبية.')
        navigate?.('record', {
          patient: item.patientId,
          patientName: item.patientName ?? '',
          encounter: encounter.id,
        })
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر بدء الزيارة.')
      }
    })
  }

  const submitBooking = () => {
    setErrors({})
    setSubmitError('')
    const parsed = createAppointmentFormSchema.safeParse(draft)
    if (!parsed.success) {
      const next: Record<string, string[]> = {}
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form')
        next[field] = [...(next[field] ?? []), issue.message]
      }
      setErrors(next)
      return
    }
    void runSubmit(async () => {
      try {
        await clinicalApi.createAppointment({
          ...parsed.data,
          ...(draft.doctorId ? { doctorId: draft.doctorId } : {}),
        })
        setBooking(false)
        setDraft(emptyBooking)
        onAction('تم حجز الموعد بنجاح.')
        reload()
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : 'تعذر حجز الموعد.')
        setErrors(errorsFrom(error))
      }
    })
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          تاريخ المواعيد
          <input
            type="date"
            className={inputClass}
            dir="ltr"
            value={date}
            onChange={(event) => setManualDate(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
          {['scheduled', 'waiting', 'in_examination', 'completed'].map((status) => (
            <span key={status} className="rounded-full bg-slate-100 px-2 py-1">
              {status.replace(/_/g, ' ')}: {counts[status] ?? 0}
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          {canCreate ? (
            <button
              type="button"
              onClick={() => setBooking(true)}
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              موعد جديد
            </button>
          ) : null}
          <button
            type="button"
            onClick={reload}
            disabled={submitting}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            تحديث
          </button>
        </div>
      </div>

      {submitError ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{submitError}</p> : null}
      {resource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل المواعيد..." /> : null}
      {resource.state.status === 'error' ? <ErrorState message={resource.state.error} onRetry={resource.reload} /> : null}
      {resource.state.status === 'ready' && rows.length === 0 ? <EmptyState message="لا توجد مواعيد لهذا اليوم." /> : null}

      {resource.state.status === 'ready' && rows.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[720px] text-right text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3">الوقت</th>
                <th className="px-4 py-3">المريض</th>
                <th className="px-4 py-3">الطبيب</th>
                <th className="px-4 py-3">السبب</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-4 py-3">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-mono text-xs text-slate-700" dir="ltr">{formatLocal(item.startAt)}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800">{item.patientName ?? '—'}</div>
                    <div className="font-mono text-[11px] text-slate-500" dir="ltr">{item.mrn ?? ''}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{item.doctorName ?? 'غير محدد'}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{item.reason ?? '—'}</td>
                  <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700"
                        disabled={submitting}
                        onClick={() => navigate?.('record', { patient: item.patientId, patientName: item.patientName ?? '' })}
                      >
                        الملف
                      </button>
                      {canManage && mode === 'reception' && item.status === 'scheduled' ? (
                        <button type="button" disabled={submitting} className="rounded-md bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60" onClick={() => checkIn(item)}>
                          تسجيل الوصول
                        </button>
                      ) : null}
                      {canManage && mode === 'doctor' && ['scheduled', 'waiting'].includes(item.status) ? (
                        <button type="button" disabled={submitting} className="rounded-md bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60" onClick={() => changeStatus(item.id, 'in_examination', 'استدعاء المريض من قائمة الانتظار')}>
                          استدعاء
                        </button>
                      ) : null}
                      {canManage && mode === 'doctor' && item.status === 'in_examination' ? (
                        <button type="button" disabled={submitting} className="rounded-md bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60" onClick={() => changeStatus(item.id, 'completed', 'إنهاء الكشف بعد المراجعة')}>
                          إنهاء الكشف
                        </button>
                      ) : null}
                      {canCreateEncounter && mode === 'doctor' && ['scheduled', 'waiting', 'in_examination'].includes(item.status) ? (
                        <button type="button" disabled={submitting} className="rounded-md bg-teal-700 px-2 py-1 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60" onClick={() => startEncounter(item)}>
                          بدء زيارة
                        </button>
                      ) : null}
                      {canManage && ['scheduled', 'waiting', 'in_examination'].includes(item.status) ? (
                        <button type="button" disabled={submitting} className="rounded-md border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 disabled:cursor-not-allowed disabled:opacity-60" onClick={() => setStatusDraft({ id: item.id, status: 'cancelled', reason: '' })}>
                          إلغاء
                        </button>
                      ) : null}
                      {canManage && ['scheduled', 'waiting'].includes(item.status) ? (
                        <button type="button" disabled={submitting} className="rounded-md border border-amber-300 px-2 py-1 text-[11px] font-semibold text-amber-700 disabled:cursor-not-allowed disabled:opacity-60" onClick={() => setStatusDraft({ id: item.id, status: 'no_show', reason: '' })}>
                          لم يحضر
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

      {booking ? (
        <FormDialog title="حجز موعد جديد" onClose={() => setBooking(false)}>
          <Field label="المريض" error={errors.patientId?.[0]}>
            <select className={inputClass} value={draft.patientId} onChange={(event) => setDraft({ ...draft, patientId: event.target.value })}>
              <option value="">اختر مريضًا</option>
              {(patients.state.data?.items ?? []).map((patient) => (
                <option key={patient.id} value={patient.id}>{patient.fullName} ({patient.mrn})</option>
              ))}
            </select>
          </Field>
          <Field label="الوقت (توقيت العيادة)" error={errors.startAt?.[0]}>
            <input type="datetime-local" dir="ltr" className={inputClass} value={draft.startAt} onChange={(event) => setDraft({ ...draft, startAt: event.target.value })} />
          </Field>
          <Field label="المدة بالدقائق" error={errors.durationMinutes?.[0]}>
            <input type="number" min={5} max={480} className={inputClass} value={draft.durationMinutes} onChange={(event) => setDraft({ ...draft, durationMinutes: event.target.value })} />
          </Field>
          <Field label="الطبيب (اختياري)">
            <select className={inputClass} value={draft.doctorId} onChange={(event) => setDraft({ ...draft, doctorId: event.target.value })}>
              <option value="">بدون طبيب محدد</option>
              {(doctors.state.data?.items ?? []).map((doctor) => (
                <option key={doctor.id} value={doctor.id}>{doctor.displayName}</option>
              ))}
            </select>
          </Field>
          <Field label="السبب" error={errors.reason?.[0]}>
            <input className={inputClass} value={draft.reason} onChange={(event) => setDraft({ ...draft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={errors} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBooking(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
            <button type="button" onClick={submitBooking} disabled={submitting} className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">حجز</button>
          </div>
        </FormDialog>
      ) : null}

      {statusDraft ? (
        <FormDialog
          title={statusDraft.status === 'cancelled' ? 'إلغاء الموعد' : 'تسجيل عدم الحضور'}
          onClose={() => setStatusDraft(null)}
        >
          <Field label="السبب (يُسجّل في سجل الموعد)">
            <textarea
              className={inputClass}
              rows={3}
              value={statusDraft.reason}
              onChange={(event) => setStatusDraft({ ...statusDraft, reason: event.target.value })}
            />
          </Field>
          {submitError ? <FormErrors errors={{ reason: [submitError] }} /> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStatusDraft(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">تراجع</button>
            <button type="button" onClick={submitStatusChange} disabled={submitting} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">تأكيد</button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
