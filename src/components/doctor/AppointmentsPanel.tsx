import { useEffect, useMemo, useRef } from 'react'
import {
  Activity,
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  ClipboardList,
  FileText,
  FlaskConical,
  MoreHorizontal,
  Pill,
  Play,
  Search,
  Stethoscope,
} from 'lucide-react'
import type { Announce } from './DashboardChrome'
import {
  minutesFromTime,
  statusMeta,
  type Appointment,
  type AppointmentStatus,
  type VitalReading,
} from './appointmentsData'

export type AppointmentFilter = AppointmentStatus | 'all'
export type AppointmentSort = 'priority' | 'time' | 'name'

type Counts = Record<AppointmentStatus | 'all', number>

type AppointmentsPanelProps = {
  appointments: Appointment[]
  counts: Counts
  loading: boolean
  error?: string
  query: string
  onQueryChange: (value: string) => void
  filter: AppointmentFilter
  onFilterChange: (filter: AppointmentFilter) => void
  sort: AppointmentSort
  onSortChange: (sort: AppointmentSort) => void
  selectedId: string | null
  onSelect: (id: string) => void
  onStart: (id: string) => void
  onComplete: (id: string) => void
  onOpenRecord: (appointment: Appointment, context: string) => void
  onOpenModule: (route: 'labs' | 'prescriptions', appointment: Appointment) => void
  onAction: Announce
}

const filterOrder: AppointmentFilter[] = ['all', 'waiting', 'in_progress', 'completed']
const arabicCollator = new Intl.Collator('ar')

function StatusBadge({ appointment }: { appointment: Appointment }) {
  const meta = statusMeta[appointment.status]
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {appointment.statusNote ? (
        <span className="rounded-xs bg-amber-50 px-1 text-[10px] font-medium leading-4 text-amber-800">
          {appointment.statusNote}
        </span>
      ) : null}
      <span
        className={`inline-flex items-center gap-1 rounded-xl px-2 py-0.5 text-[10px] font-semibold leading-4 ${meta.badge}`}
      >
        {meta.label}
        <span className={`h-1.5 w-1.5 rounded-xl ${meta.dot}`} aria-hidden="true" />
      </span>
    </div>
  )
}

function RowActions({
  appointment,
  onSelect,
  onStart,
  onOpenRecord,
  onAction,
}: {
  appointment: Appointment
  onSelect: () => void
  onStart: () => void
  onOpenRecord: () => void
  onAction: Announce
}) {
  if (appointment.status === 'in_progress') {
    return (
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          aria-label="خيارات إضافية"
          onClick={() => onAction(`تم فتح خيارات كشف ${appointment.patient}.`)}
          className="flex h-7 w-7 items-center justify-center rounded-xs bg-blue-50 text-zinc-700"
        >
          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onSelect}
          className="inline-flex items-center gap-1 rounded-xs bg-slate-900 px-2 py-1 text-xs font-semibold leading-4 text-white"
        >
          جلسة الكشف
          <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    )
  }

  if (appointment.status === 'waiting') {
    return (
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={onOpenRecord}
          className="inline-flex items-center gap-1 rounded-xs bg-blue-50 px-2 py-1 text-xs font-semibold leading-4 text-slate-900"
        >
          الملف الطبي
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onStart}
          className="inline-flex items-center gap-1 rounded-xs bg-sky-100 px-2 py-1 text-xs font-semibold leading-4 text-slate-900"
        >
          بدء الكشف
          <Play className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={onOpenRecord}
      className="inline-flex items-center gap-1 rounded-xs bg-blue-50 px-2 py-1 text-xs font-medium leading-4 text-zinc-700"
    >
      عرض التقرير
      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  )
}

function AppointmentRow({
  appointment,
  selected,
  onSelect,
  onStart,
  onOpenRecord,
  onAction,
}: {
  appointment: Appointment
  selected: boolean
  onSelect: () => void
  onStart: () => void
  onOpenRecord: () => void
  onAction: Announce
}) {
  const dimmed = appointment.status === 'completed'
  const highlighted = appointment.status === 'in_progress'

  return (
    <tr
      className={`border-b border-blue-50/70 transition-colors ${
        selected ? 'bg-sky-50/70' : highlighted ? 'bg-emerald-700/5' : dimmed ? 'bg-white opacity-75' : 'bg-white'
      }`}
      aria-selected={selected}
    >
      <td className="px-3 py-3">
        <RowActions
          appointment={appointment}
          onSelect={onSelect}
          onStart={onStart}
          onOpenRecord={onOpenRecord}
          onAction={onAction}
        />
      </td>
      <td className="px-2 py-3">
        <StatusBadge appointment={appointment} />
      </td>
      <td className="px-3 py-3 text-right">
        <span className="text-xs font-normal leading-4 text-zinc-700">{appointment.reason}</span>
      </td>
      <td className="px-2 py-3 text-right text-xs font-normal leading-4 text-zinc-700">
        <span className="font-mono">{appointment.age}</span> سنة / {appointment.gender}
      </td>
      <td className="px-3 py-3">
        <button
          type="button"
          onClick={onSelect}
          className="flex w-full items-center justify-end gap-2 text-right"
          aria-label={`اختيار المريض ${appointment.patient}`}
        >
          <span className="min-w-0">
            <span className="block truncate text-xs font-bold leading-5 text-slate-900">{appointment.patient}</span>
            {appointment.allergies.length > 0 ? (
              <span className="mt-0.5 block text-[10px] font-semibold leading-4 text-red-700">
                {appointment.allergies[0]}
              </span>
            ) : null}
          </span>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-950 text-xs font-semibold text-white">
            {appointment.patient.charAt(0)}
          </span>
        </button>
      </td>
      <td className="px-2 py-3 text-left">
        <span className="font-mono text-xs font-medium leading-4 text-zinc-700">#{appointment.mrn}</span>
      </td>
      <td className="px-3 py-3 text-right">
        <span
          className={`font-mono text-xs leading-4 ${
            dimmed ? 'font-medium text-zinc-500' : 'font-bold text-slate-900'
          }`}
        >
          {appointment.time} {appointment.period}
        </span>
      </td>
    </tr>
  )
}

function VitalCard({ reading }: { reading: VitalReading }) {
  return (
    <div className="rounded-sm bg-blue-50 p-2">
      <p className="text-[10px] font-semibold leading-4 text-zinc-700">{reading.label}</p>
      <div className="flex items-baseline justify-between gap-1 pt-0.5">
        <span className="font-mono text-base font-bold leading-6 text-slate-900">{reading.value}</span>
        <span className="font-mono text-[10px] leading-4 text-zinc-500">{reading.unit}</span>
      </div>
      <p
        className={`text-[10px] font-medium leading-4 ${
          reading.tone === 'warning' ? 'text-red-700' : 'text-emerald-700'
        }`}
      >
        {reading.status}
      </p>
    </div>
  )
}

function ExaminationPanel({
  appointment,
  onStart,
  onComplete,
  onOpenRecord,
  onOpenModule,
  onAction,
}: {
  appointment: Appointment
  onStart: () => void
  onComplete: () => void
  onOpenRecord: () => void
  onOpenModule: (route: 'labs' | 'prescriptions') => void
  onAction: Announce
}) {
  const meta = statusMeta[appointment.status]
  const vitalList: VitalReading[] = [
    appointment.vitals.bloodPressure,
    appointment.vitals.pulse,
    appointment.vitals.temperature,
    appointment.vitals.rbs,
  ]

  return (
    <section className="flex w-full flex-col gap-3 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-xs bg-blue-50 px-2 py-0.5 font-mono text-xs font-bold leading-4 text-slate-900">
          ملف: #{appointment.mrn}
        </span>
        <div className="flex items-center gap-1">
          <span className="text-xs font-bold uppercase leading-4 tracking-wide text-emerald-700">
            {appointment.status === 'in_progress' ? 'الآن في غرفة الفحص' : meta.label}
          </span>
          <span className={`h-2.5 w-2.5 rounded-xl ${meta.dot}`} aria-hidden="true" />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg bg-blue-50 px-3 py-2">
        <div className="min-w-0 text-right">
          <p className="truncate text-base font-bold leading-6 text-slate-900">{appointment.patient}</p>
          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5 text-[10px] font-semibold leading-4 text-zinc-700">
            <span className="font-mono">فصيلة: {appointment.bloodType}</span>
            <span>•</span>
            <span>{appointment.gender}</span>
            <span>•</span>
            <span className="font-mono">{appointment.age} سنة</span>
            <span>•</span>
            <span className="font-mono">{appointment.queueCode}</span>
          </div>
        </div>
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-sky-950 text-white">
          <Stethoscope className="h-5 w-5" aria-hidden="true" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="flex flex-col gap-3 xl:col-span-5">
          {appointment.allergies.length > 0 ? (
            <div className="rounded-sm bg-rose-200 px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <div className="text-right">
                  <p className="text-xs font-bold leading-4 text-red-700">حساسية دوائية مسجلة حرجة</p>
                  <p className="pt-0.5 text-xs font-medium leading-4 text-red-800">
                    {appointment.allergies.join(' — ')}
                  </p>
                </div>
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              </div>
            </div>
          ) : null}

          <div className="rounded-sm bg-blue-50 px-3 py-2">
            <p className="text-[10px] font-bold leading-4 text-zinc-700">شكوى المريض المسجلة:</p>
            <p className="pt-0.5 text-right text-xs font-normal leading-5 text-slate-900">
              {appointment.complaint}
            </p>
          </div>

          <div className="rounded-sm border border-blue-100 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold leading-4 text-slate-900">سبب الزيارة</p>
              <Activity className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            </div>
            <p className="pt-1 text-right text-xs font-normal leading-5 text-zinc-700">{appointment.reason}</p>
          </div>

          <button
            type="button"
            onClick={onOpenRecord}
            className="inline-flex w-fit items-center gap-1 text-[10px] font-semibold leading-4 text-emerald-700 hover:underline"
          >
            الوصول السريع إلى السوابق المرضية
            <ClipboardList className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        <div className="xl:col-span-7">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold leading-4 text-zinc-500">
              قيم تجريبية للعرض فقط — ليست قياسات حقيقية
            </span>
            <div className="flex items-center gap-1">
              <span className="text-xs font-bold leading-4 text-slate-900">المؤشرات الحيوية بالاستقبال</span>
              <Activity className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {vitalList.map((reading) => (
              <VitalCard key={reading.label} reading={reading} />
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenRecord}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-bold leading-4 text-white"
          >
            فتح السجل الطبي وبدء التشخيص
            <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {appointment.status === 'waiting' ? (
            <button
              type="button"
              onClick={onStart}
              className="inline-flex h-10 items-center gap-1 rounded-sm bg-emerald-700 px-4 text-xs font-semibold leading-4 text-white"
            >
              بدء الكشف
              <Play className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {appointment.status === 'in_progress' ? (
            <>
              <button
                type="button"
                onClick={() => onAction(`جلسة الكشف جارية مع ${appointment.patient}.`)}
                className="inline-flex h-10 items-center gap-1 rounded-sm bg-sky-100 px-4 text-xs font-semibold leading-4 text-slate-900"
              >
                جلسة الكشف
                <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onComplete}
                className="inline-flex h-10 items-center gap-1 rounded-sm bg-emerald-700 px-4 text-xs font-semibold leading-4 text-white"
              >
                إكمال الكشف
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenModule('labs')}
            className="inline-flex h-8 items-center gap-1 rounded-sm bg-blue-50 px-6 text-xs font-semibold leading-4 text-emerald-700"
          >
            طلب فحص مخبري
            <FlaskConical className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenModule('prescriptions')}
            className="inline-flex h-8 items-center gap-1 rounded-sm bg-blue-50 px-6 text-xs font-semibold leading-4 text-slate-900"
          >
            وصفة سريعة
            <Pill className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  )
}

function LoadingState() {
  return (
    <section className="rounded-lg bg-white p-4 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="h-8 w-64 animate-pulse rounded-sm bg-blue-50" />
      <div className="mt-4 flex flex-col gap-2">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="h-12 animate-pulse rounded-sm bg-slate-50" />
        ))}
      </div>
      <p className="mt-3 text-right text-xs font-medium text-zinc-500">جارٍ تحميل مواعيد العيادة...</p>
    </section>
  )
}

export function AppointmentsPanel({
  appointments,
  counts,
  loading,
  error,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  sort,
  onSortChange,
  selectedId,
  onSelect,
  onStart,
  onComplete,
  onOpenRecord,
  onOpenModule,
  onAction,
}: AppointmentsPanelProps) {
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('ar')
    const filtered = appointments
      .filter((item) => filter === 'all' || item.status === filter)
      .filter((item) =>
        [item.patient, item.mrn, item.patientId, item.phone, item.reason]
          .join(' ')
          .toLocaleLowerCase('ar')
          .includes(needle),
      )

    const sorted = [...filtered]
    if (sort === 'priority') {
      sorted.sort((a, b) => a.priority - b.priority)
    } else if (sort === 'time') {
      sorted.sort(
        (a, b) =>
          minutesFromTime(a.time, a.period) - minutesFromTime(b.time, b.period),
      )
    } else {
      sorted.sort((a, b) => arabicCollator.compare(a.patient, b.patient))
    }
    return sorted
  }, [appointments, filter, query, sort])

  const selected =
    appointments.find((item) => item.id === selectedId) ??
    appointments.find((item) => item.status === 'in_progress')

  if (loading) {
    return <LoadingState />
  }

  if (error) {
    return (
      <section className="rounded-lg bg-white p-6 text-center shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100">
          <AlertTriangle className="h-5 w-5 text-red-700" aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-bold text-slate-900">تعذّر تحميل مواعيد العيادة</p>
        <p className="mt-1 text-xs font-medium text-zinc-500">{error}</p>
      </section>
    )
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-white p-2 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold leading-4 text-zinc-700">الفرز حسب:</span>
          <label className="sr-only" htmlFor="appointment-sort">
            الفرز حسب
          </label>
          <select
            id="appointment-sort"
            value={sort}
            onChange={(event) => onSortChange(event.target.value as AppointmentSort)}
            className="h-8 rounded-sm bg-blue-50 px-2 text-xs font-semibold leading-4 text-zinc-700 outline-none focus:ring-1 focus:ring-sky-950"
          >
            <option value="priority">أولوية الحضور</option>
            <option value="time">وقت الموعد</option>
            <option value="name">اسم المريض</option>
          </select>
        </div>

        <div className="relative min-w-[240px] max-w-[512px] flex-1">
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            aria-label="البحث بالاسم أو رقم الملف الطبي أو الهاتف"
            placeholder="ابحث بالاسم، رقم الملف الطبي (MRN)، أو الهاتف..."
            className="h-9 w-full rounded-sm bg-blue-50 py-2 pl-9 pr-3 text-right text-xs font-normal leading-4 text-slate-900 outline-none placeholder:text-zinc-500 focus:ring-1 focus:ring-sky-950"
          />
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <kbd className="absolute right-1 top-1/2 -translate-y-1/2 rounded-xs bg-white px-1 py-0.5 font-serif text-[10px] font-semibold leading-4 text-zinc-500">
            ⌘K
          </kbd>
        </div>

        <div
          role="tablist"
          aria-label="تصفية المواعيد حسب الحالة"
          className="flex flex-wrap items-center gap-0.5 rounded-sm bg-blue-50 p-1"
        >
          {filterOrder.map((value) => {
            const label =
              value === 'all'
                ? 'الكل'
                : statusMeta[value].tabLabel
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filter === value}
                onClick={() => onFilterChange(value)}
                className={`rounded-sm px-3 py-1 text-xs leading-4 transition-colors ${
                  filter === value
                    ? bgWhiteTabClass
                    : 'font-medium text-zinc-700 hover:bg-white/60'
                }`}
              >
                {label} ({counts[value]})
              </button>
            )
          })}
        </div>
      </section>

      <section className="overflow-hidden rounded-lg bg-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 px-3 py-2">
          <div className="flex items-center gap-3">
            <LegendDot label="انتظار بالصالة" dot="bg-amber-500" />
            <LegendDot label="بالكشف" dot="bg-emerald-700" />
            <LegendDot label="منتهي" dot="bg-neutral-300" />
          </div>
          <div className="flex items-center gap-1">
            <CalendarCheck2 className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
            <h2 className="text-xs font-bold leading-4 text-slate-900">جدول زيارات العيادة المباشر</h2>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] table-fixed border-collapse text-right">
            <colgroup>
              <col className="w-32" />
              <col className="w-[112px]" />
              <col className="w-40" />
              <col className="w-20" />
              <col className="w-44" />
              <col className="w-16" />
              <col className="w-20" />
            </colgroup>
            <thead>
              <tr className="bg-white text-xs font-semibold leading-4 text-zinc-700">
                <th scope="col" className="px-3 py-4 text-right">الإجراء السريع</th>
                <th scope="col" className="px-2 py-4 text-right">حالة الحضور</th>
                <th scope="col" className="px-3 py-4 text-right">سبب الزيارة</th>
                <th scope="col" className="px-2 py-4 text-right">العمر / النوع</th>
                <th scope="col" className="px-3 py-4 text-right">اسم المريض</th>
                <th scope="col" className="px-2 py-4 text-right">رقم الملف</th>
                <th scope="col" className="px-3 py-4 text-right">الموعد</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center">
                    <Search className="mx-auto h-5 w-5 text-zinc-400" aria-hidden="true" />
                    <p className="mt-2 text-xs font-semibold text-slate-900">لا توجد مواعيد مطابقة للبحث أو التصفية الحالية.</p>
                    <p className="mt-1 text-[10px] font-medium text-zinc-500">جرّب تغيير كلمة البحث أو حالة الموعد.</p>
                  </td>
                </tr>
              ) : (
                visible.map((appointment) => (
                  <AppointmentRow
                    key={appointment.id}
                    appointment={appointment}
                    selected={appointment.id === selectedId}
                    onSelect={() => onSelect(appointment.id)}
                    onStart={() => onStart(appointment.id)}
                    onOpenRecord={() => onOpenRecord(appointment, 'file')}
                    onAction={onAction}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 px-3 py-2">
          <button
            type="button"
            onClick={() => onAction('سيتم عرض أرشيف كامل المواعيد.')}
            className="text-[10px] font-semibold leading-4 text-emerald-700 hover:underline"
          >
            عرض أرشيف كامل المواعيد
          </button>
          <div className="flex flex-wrap items-center gap-3 text-[10px] font-semibold leading-4 text-zinc-700">
            <span className="text-slate-900">متوسط زمن الكشف الفعلي: 14 دقيقة / مريض</span>
            <span className="h-1 w-1 rounded-xl bg-zinc-500" aria-hidden="true" />
            <span>المتبقي اليوم: {counts.waiting} مواعيد</span>
          </div>
        </div>
      </section>

      {selected ? (
        <ExaminationPanel
          appointment={selected}
          onStart={() => onStart(selected.id)}
          onComplete={() => onComplete(selected.id)}
          onOpenRecord={() => onOpenRecord(selected, 'examination')}
          onOpenModule={(route) => onOpenModule(route, selected)}
          onAction={onAction}
        />
      ) : null}
    </div>
  )
}

const bgWhiteTabClass = 'bg-white font-bold text-slate-900 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]'

function LegendDot({ label, dot }: { label: string; dot: string }) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-[10px] font-semibold leading-4 text-zinc-700">{label}</span>
      <span className={`h-2 w-2 rounded-xl ${dot}`} aria-hidden="true" />
    </div>
  )
}
