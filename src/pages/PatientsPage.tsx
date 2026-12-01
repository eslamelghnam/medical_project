import { useMemo, useState } from 'react'
import type { Navigate } from '../appRoutes'
import { useAuth } from '../auth/useAuth'
import { ErrorState, Field, FormDialog, FormErrors, LoadingState, StatusBadge } from '../components/clinical/ClinicalUi'
import { inputClass } from '../components/clinical/clinicalUiUtils'
import { AppShell } from '../components/layout/AppShell'
import { useClinicalPermission } from '../hooks/useClinicalPermission'
import { usePlatformResource } from '../hooks/usePlatformResource'
import { ApiError } from '../lib/authApi'
import { clinicApi } from '../lib/clinicApi'
import { clinicalApi, type ClinicalPatient } from '../lib/clinicalApi'
import { createAppointmentFormSchema, createPatientFormSchema } from '../schemas/clinical'

type PatientsPageProps = { navigate?: Navigate }

type PatientDraft = {
  fullName: string
  phoneE164: string
  dateOfBirth: string
  genderCode: string
  nationalId: string
  reason: string
}

type BookingDraft = {
  patientId: string
  doctorId: string
  startAt: string
  durationMinutes: string
  reason: string
}

const emptyPatient: PatientDraft = {
  fullName: '',
  phoneE164: '',
  dateOfBirth: '',
  genderCode: '',
  nationalId: '',
  reason: '',
}

function fieldErrorsFrom(error: unknown): Record<string, string[]> {
  return error instanceof ApiError ? error.fieldErrors : {}
}

function messageFrom(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function PatientsPage({ navigate }: PatientsPageProps) {
  const { me } = useAuth()
  const canCreate = useClinicalPermission('tenant.patients.create')
  const canBook = useClinicalPermission('tenant.appointments.create')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<'patient' | 'booking' | null>(null)
  const [patientDraft, setPatientDraft] = useState<PatientDraft>(emptyPatient)
  const [bookingDraft, setBookingDraft] = useState<BookingDraft>({
    patientId: '',
    doctorId: '',
    startAt: '',
    durationMinutes: '30',
    reason: '',
  })
  const [formErrors, setFormErrors] = useState<Record<string, string[]>>({})
  const [submitError, setSubmitError] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [revision, setRevision] = useState(0)

  const go: Navigate = (route, params) => navigate?.(route, params)
  const key = `${search}:${page}:${revision}`
  const resource = usePlatformResource(
    () => clinicalApi.listPatients({ search, page, pageSize: 10, sort: 'created' }),
    key,
  )
  const doctors = usePlatformResource(
    () => clinicApi.listDoctors({ pageSize: 50 }),
    `doctors:${me?.activeTenantId ?? ''}`,
    canBook,
  )

  const rows = useMemo(() => resource.state.data?.items ?? [], [resource.state.data])
  const notify = (message: string) => setAnnouncement(message)
  const refresh = () => setRevision((value) => value + 1)

  const submitPatient = async () => {
    setFormErrors({})
    setSubmitError('')
    const parsed = createPatientFormSchema.safeParse(patientDraft)
    if (!parsed.success) {
      const errors: Record<string, string[]> = {}
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form')
        errors[field] = [...(errors[field] ?? []), issue.message]
      }
      setFormErrors(errors)
      return
    }
    const value = parsed.data
    try {
      const created = await clinicalApi.createPatient({
        fullName: value.fullName,
        ...(value.phoneE164 ? { phoneE164: value.phoneE164 } : {}),
        ...(value.dateOfBirth ? { dateOfBirth: value.dateOfBirth } : {}),
        ...(value.genderCode ? { genderCode: value.genderCode as 'male' | 'female' | 'other' | 'unknown' } : {}),
        ...(value.nationalId ? { nationalId: value.nationalId } : {}),
        reason: value.reason,
      })
      setDialog(null)
      setPatientDraft(emptyPatient)
      refresh()
      notify(`تم تسجيل المريض ${created.fullName} برقم ${created.mrn}.`)
    } catch (error) {
      setSubmitError(messageFrom(error, 'تعذر تسجيل المريض.'))
      setFormErrors(fieldErrorsFrom(error))
    }
  }

  const submitBooking = async () => {
    setFormErrors({})
    setSubmitError('')
    const parsed = createAppointmentFormSchema.safeParse(bookingDraft)
    if (!parsed.success) {
      const errors: Record<string, string[]> = {}
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form')
        errors[field] = [...(errors[field] ?? []), issue.message]
      }
      setFormErrors(errors)
      return
    }
    try {
      await clinicalApi.createAppointment({
        ...parsed.data,
        ...(bookingDraft.doctorId ? { doctorId: bookingDraft.doctorId } : {}),
      })
      setDialog(null)
      setBookingDraft({ patientId: '', doctorId: '', startAt: '', durationMinutes: '30', reason: '' })
      notify('تم حجز الموعد بنجاح.')
    } catch (error) {
      setSubmitError(messageFrom(error, 'تعذر حجز الموعد.'))
      setFormErrors(fieldErrorsFrom(error))
    }
  }

  return (
    <AppShell
      active="patients"
      navigate={go}
      onAction={notify}
      breadcrumb="سجل المرضى والمواعيد"
      contentClassName="bg-slate-50"
      topSearchValue={search}
      onTopSearchChange={(value) => {
        setSearch(value)
        setPage(1)
      }}
      userFullName={me?.user.fullName}
      userRole={me?.memberships[0]?.roleName}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">المرضى</h1>
            <p className="mt-1 text-xs text-slate-500">بيانات حقيقية محصورة داخل العيادة الحالية.</p>
          </div>
          {canCreate ? (
            <button
              type="button"
              onClick={() => setDialog('patient')}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              تسجيل مريض جديد
            </button>
          ) : null}
        </div>

        {resource.state.status === 'loading' ? <LoadingState label="جارٍ تحميل المرضى..." /> : null}
        {resource.state.status === 'error' ? (
          <ErrorState message={resource.state.error} onRetry={resource.reload} />
        ) : null}
        {resource.state.status === 'ready' && rows.length === 0 ? <EmptyStateCompat message="لا يوجد مرضى مطابقون للبحث." /> : null}

        {resource.state.status === 'ready' && rows.length > 0 ? (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[640px] text-right text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3">المريض</th>
                  <th className="px-4 py-3">الملف</th>
                  <th className="px-4 py-3">الهاتف</th>
                  <th className="px-4 py-3">تاريخ الميلاد</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((patient: ClinicalPatient) => (
                  <tr key={patient.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-semibold text-slate-800">{patient.fullName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr">
                      {patient.mrn}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr">
                      {patient.phoneE164 ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{patient.dateOfBirth ?? '—'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={patient.status} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => go('record', { patient: patient.id, patientName: patient.fullName })}
                          className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          الملف الطبي
                        </button>
                        {canBook ? (
                          <button
                            type="button"
                            onClick={() => {
                              setBookingDraft((current) => ({ ...current, patientId: patient.id }))
                              setDialog('booking')
                            }}
                            className="rounded-md bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            حجز موعد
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

        {resource.state.status === 'ready' && (resource.state.data?.total ?? 0) > 10 ? (
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>الصفحة {page}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-40"
              >
                السابق
              </button>
              <button
                type="button"
                disabled={page * 10 >= (resource.state.data?.total ?? 0)}
                onClick={() => setPage((value) => value + 1)}
                className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-40"
              >
                التالي
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {dialog === 'patient' ? (
        <FormDialog title="تسجيل مريض جديد" onClose={() => setDialog(null)}>
          <Field label="الاسم الكامل" error={formErrors.fullName?.[0]}>
            <input className={inputClass} value={patientDraft.fullName} onChange={(event) => setPatientDraft({ ...patientDraft, fullName: event.target.value })} />
          </Field>
          <Field label="الهاتف الدولي" error={formErrors.phoneE164?.[0]}>
            <input className={inputClass} dir="ltr" placeholder="+9665..." value={patientDraft.phoneE164} onChange={(event) => setPatientDraft({ ...patientDraft, phoneE164: event.target.value })} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="تاريخ الميلاد" error={formErrors.dateOfBirth?.[0]}>
              <input type="date" className={inputClass} value={patientDraft.dateOfBirth} onChange={(event) => setPatientDraft({ ...patientDraft, dateOfBirth: event.target.value })} />
            </Field>
            <Field label="النوع" error={formErrors.genderCode?.[0]}>
              <select className={inputClass} value={patientDraft.genderCode} onChange={(event) => setPatientDraft({ ...patientDraft, genderCode: event.target.value })}>
                <option value="">غير محدد</option>
                <option value="male">ذكر</option>
                <option value="female">أنثى</option>
                <option value="other">أخرى</option>
                <option value="unknown">غير معروف</option>
              </select>
            </Field>
          </div>
          <Field label="رقم الهوية (اختياري)" error={formErrors.nationalId?.[0]}>
            <input className={inputClass} dir="ltr" value={patientDraft.nationalId} onChange={(event) => setPatientDraft({ ...patientDraft, nationalId: event.target.value })} />
          </Field>
          <Field label="سبب التسجيل" error={formErrors.reason?.[0]}>
            <input className={inputClass} value={patientDraft.reason} onChange={(event) => setPatientDraft({ ...patientDraft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={formErrors} />
          {submitError ? <p role="alert" className="text-xs text-rose-700">{submitError}</p> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
            <button type="button" onClick={submitPatient} className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">حفظ</button>
          </div>
        </FormDialog>
      ) : null}

      {dialog === 'booking' ? (
        <FormDialog title="حجز موعد" onClose={() => setDialog(null)}>
          <Field label="المريض" error={formErrors.patientId?.[0]}>
            <select className={inputClass} value={bookingDraft.patientId} onChange={(event) => setBookingDraft({ ...bookingDraft, patientId: event.target.value })}>
              <option value="">اختر مريضًا</option>
              {rows.map((patient) => (
                <option key={patient.id} value={patient.id}>{patient.fullName} ({patient.mrn})</option>
              ))}
            </select>
          </Field>
          <Field label="وقت الموعد (توقيت العيادة)" error={formErrors.startAt?.[0]}>
            <input type="datetime-local" className={inputClass} dir="ltr" value={bookingDraft.startAt} onChange={(event) => setBookingDraft({ ...bookingDraft, startAt: event.target.value })} />
          </Field>
          <Field label="المدة بالدقائق" error={formErrors.durationMinutes?.[0]}>
            <input type="number" min={5} max={480} className={inputClass} value={bookingDraft.durationMinutes} onChange={(event) => setBookingDraft({ ...bookingDraft, durationMinutes: event.target.value })} />
          </Field>
          <Field label="الطبيب (اختياري)" error={formErrors.doctorId?.[0]}>
            <select
              className={inputClass}
              value={bookingDraft.doctorId}
              onChange={(event) => setBookingDraft({ ...bookingDraft, doctorId: event.target.value })}
            >
              <option value="">بدون طبيب محدد</option>
              {(doctors.state.data?.items ?? []).map((doctor) => (
                <option key={doctor.id} value={doctor.id}>{doctor.displayName}</option>
              ))}
            </select>
          </Field>
          <Field label="السبب" error={formErrors.reason?.[0]}>
            <input className={inputClass} value={bookingDraft.reason} onChange={(event) => setBookingDraft({ ...bookingDraft, reason: event.target.value })} />
          </Field>
          <FormErrors errors={formErrors} />
          {submitError ? <p role="alert" className="text-xs text-rose-700">{submitError}</p> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">إلغاء</button>
            <button type="button" onClick={submitBooking} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white">حجز</button>
          </div>
        </FormDialog>
      ) : null}

      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
    </AppShell>
  )
}

function EmptyStateCompat({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
      {message}
    </div>
  )
}
