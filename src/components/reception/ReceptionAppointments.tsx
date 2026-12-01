import { useMemo, useState } from 'react'
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  FileText,
  MoreHorizontal,
} from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

type StatusKey = 'waiting' | 'arrived' | 'inside' | 'done' | 'cancelled'
type DoctorKey = 'all' | 'ahmad' | 'sara' | 'walid'

type Appointment = {
  time: string
  timeNote?: string
  timeNoteClass?: string
  timeMuted?: boolean
  patient: string
  mrn: string
  contact: string
  doctor: string
  clinic: string
  kind: string
  status: string
  statusClass: string
  dotClass: string
  statusKey: StatusKey
  action: string
  actionClass: string
  actionIcon: React.ReactNode
  doctorKey: Exclude<DoctorKey, 'all'>
  rowClass?: string
}

const appointments: Appointment[] = [
  {
    time: '10:00 ص',
    patient: 'طارق عبد الرحمن الهاشمي',
    mrn: '#MRN-9201',
    contact: '0504118923 • هوية: 108392****',
    doctor: 'د. أحمد المنصور',
    clinic: 'عيادة الباطنة والقلب (غرفة 102)',
    kind: 'كشف جديد',
    status: 'في الانتظار (لم يحضر)',
    statusClass: 'bg-sky-100 text-zinc-700',
    dotClass: 'bg-zinc-500',
    statusKey: 'waiting',
    action: 'تسجيل الحضور',
    actionClass: 'bg-emerald-700 text-white',
    actionIcon: <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />,
    doctorKey: 'ahmad',
  },
  {
    time: '10:15 ص',
    timeNote: 'وصل 10:08',
    timeNoteClass: 'bg-teal-200/40 text-emerald-700',
    patient: 'سارة إبراهيم القحطاني',
    mrn: '#MRN-8432',
    contact: '0552390114 • هوية: 103948****',
    doctor: 'د. سارة الشهري',
    clinic: 'عيادة الجلدية والتجميل (غرفة 105)',
    kind: 'مراجعة دورية',
    status: 'حضر بالصالة (انتظار 8د)',
    statusClass: 'bg-teal-200 text-emerald-700',
    dotClass: 'bg-emerald-700',
    statusKey: 'arrived',
    action: 'توجيه للعيادة',
    actionClass: 'bg-slate-900 text-white',
    actionIcon: <ArrowLeft className="h-2.5 w-2.5" aria-hidden="true" />,
    doctorKey: 'sara',
  },
  {
    time: '09:45 ص',
    timeNote: 'بدأ منذ 20د',
    timeNoteClass: 'bg-blue-100 text-slate-900',
    patient: 'عبدالله بن خالد العتيبي',
    mrn: '#MRN-7719',
    contact: '0568840291 • هوية: 104471****',
    doctor: 'د. سارة الشهري',
    clinic: 'عيادة الجلدية والتجميل (غرفة 105)',
    kind: 'جلسة علاجية',
    status: 'داخل الكشف الآن',
    statusClass: 'bg-slate-900 text-white',
    dotClass: 'bg-teal-200',
    statusKey: 'inside',
    action: 'الجلسة جارية',
    actionClass: 'bg-sky-100 text-zinc-700',
    actionIcon: <Activity className="h-2.5 w-3" aria-hidden="true" />,
    doctorKey: 'sara',
  },
  {
    time: '09:15 ص',
    timeNote: 'انتهى 09:40',
    timeNoteClass: 'text-zinc-500',
    timeMuted: true,
    patient: 'ريان محمد الدوسري',
    mrn: '#MRN-6590',
    contact: '0539981204 • مرافق: محمد الدوسري',
    doctor: 'د. وليد الزهراني',
    clinic: 'عيادة طب الأطفال (غرفة 108)',
    kind: 'تطعيم دوري',
    status: 'مكتمل ومغادر',
    statusClass: 'bg-sky-100 text-zinc-700',
    dotClass: 'bg-emerald-700',
    statusKey: 'done',
    action: 'الفاتورة / المراجعة',
    actionClass: 'bg-blue-50 text-slate-900',
    actionIcon: <FileText className="h-3 w-3" aria-hidden="true" />,
    doctorKey: 'walid',
  },
  {
    time: '10:30 ص',
    timeNote: 'وصل 10:12',
    timeNoteClass: 'bg-teal-200/40 text-emerald-700',
    patient: 'فاطمة علي السبيعي',
    mrn: '#MRN-9411',
    contact: '0541109923 • هوية: 109283****',
    doctor: 'د. أحمد المنصور',
    clinic: 'عيادة الباطنة والقلب (غرفة 102)',
    kind: 'استشارة متابعة',
    status: 'حضر بالصالة (التالي بالدور)',
    statusClass: 'bg-teal-200 text-emerald-700',
    dotClass: 'bg-emerald-700',
    statusKey: 'arrived',
    action: 'توجيه للعيادة',
    actionClass: 'bg-slate-900 text-white',
    actionIcon: <ArrowLeft className="h-2.5 w-2.5" aria-hidden="true" />,
    doctorKey: 'ahmad',
  },
  {
    time: '11:00 ص',
    timeMuted: true,
    patient: 'منصور فهد الشمري',
    mrn: '#MRN-5322',
    contact: '0509923812 • اعتذار هاتفي مسبق',
    doctor: 'د. وليد الزهراني',
    clinic: 'عيادة طب الأطفال (غرفة 108)',
    kind: 'كشف عام',
    status: 'ملغي من المريض',
    statusClass: 'bg-rose-200 text-red-800',
    dotClass: 'bg-red-800',
    statusKey: 'cancelled',
    action: 'إعادة جدولة',
    actionClass: 'bg-sky-100 text-slate-900',
    actionIcon: <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />,
    doctorKey: 'walid',
    rowClass: 'opacity-60',
  },
]

const statusChips: Array<{ key: StatusKey | 'all'; label: string; count: string }> = [
  { key: 'all', label: 'الكل', count: '24' },
  { key: 'arrived', label: 'حضر', count: '5' },
  { key: 'waiting', label: 'في الانتظار', count: '4' },
  { key: 'inside', label: 'في الكشف', count: '2' },
  { key: 'done', label: 'مكتمل', count: '8' },
  { key: 'cancelled', label: 'ملغي', count: '1' },
]

const doctorOptions: Array<{ key: DoctorKey; label: string }> = [
  { key: 'all', label: 'جميع الأطباء والعيادات' },
  { key: 'ahmad', label: 'د. أحمد المنصور' },
  { key: 'sara', label: 'د. سارة الشهري' },
  { key: 'walid', label: 'د. وليد الزهراني' },
]

export function ReceptionAppointments({
  query,
  onAction,
}: {
  query: string
  onAction: Announce
}) {
  const [statusFilter, setStatusFilter] = useState<StatusKey | 'all'>('all')
  const [doctorFilter, setDoctorFilter] = useState<DoctorKey>('all')

  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return appointments.filter((appointment) => {
      const searchable = [
        appointment.patient,
        appointment.mrn,
        appointment.contact,
        appointment.doctor,
        appointment.clinic,
        appointment.kind,
        appointment.status,
      ]
        .join(' ')
        .toLowerCase()
      const matchesQuery = !normalized || searchable.includes(normalized)
      const matchesStatus = statusFilter === 'all' || appointment.statusKey === statusFilter
      const matchesDoctor = doctorFilter === 'all' || appointment.doctorKey === doctorFilter
      return matchesQuery && matchesStatus && matchesDoctor
    })
  }, [query, statusFilter, doctorFilter])

  return (
    <section className="w-full overflow-hidden rounded-lg bg-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex w-full flex-wrap items-center justify-between gap-3 bg-blue-50 p-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="خيارات تصفية إضافية"
            onClick={() => onAction('سيتم فتح خيارات التصفية.')}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-zinc-700 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
          >
            <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <div className="flex items-center gap-1 rounded-lg bg-white px-3 py-1">
            <span className="text-[10px] font-semibold leading-4 text-zinc-500">الطبيب:</span>
            <select
              aria-label="تصفية حسب الطبيب"
              value={doctorFilter}
              onChange={(event) => setDoctorFilter(event.target.value as DoctorKey)}
              className="max-w-[190px] bg-transparent text-right text-xs font-semibold leading-4 text-slate-900 outline-none"
            >
              {doctorOptions.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1">
          {statusChips.map((chip) => {
            const active = statusFilter === chip.key
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setStatusFilter(chip.key)}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold leading-4 ${
                  active ? 'bg-slate-900 text-white' : 'text-zinc-700 hover:bg-white'
                }`}
              >
                <span
                  className={`rounded-xl px-1 py-0.5 font-mono text-[10px] font-semibold leading-4 ${
                    active ? 'bg-white/20 text-white' : 'bg-sky-100 text-zinc-700'
                  }`}
                >
                  {chip.count}
                </span>
                <span>{chip.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[1120px] table-fixed border-collapse text-right">
          <colgroup>
            <col className="w-[88px]" />
            <col className="w-[160px]" />
            <col className="w-[190px]" />
            <col className="w-[100px]" />
            <col className="w-[170px]" />
            <col className="w-[280px]" />
            <col className="w-[170px]" />
          </colgroup>
          <thead>
            <tr className="border-b border-sky-100 bg-white text-xs font-semibold leading-4 text-zinc-700">
              <th scope="col" className="p-3 text-right">خيارات</th>
              <th scope="col" className="p-3 text-center">الإجراء السريع والتحكم</th>
              <th scope="col" className="p-3 text-right">حالة الموعد</th>
              <th scope="col" className="p-3 text-right">نوع الموعد</th>
              <th scope="col" className="p-3 text-right">الطبيب والعيادة</th>
              <th scope="col" className="p-3 text-right">اسم المريض ورقم الملف</th>
              <th scope="col" className="p-3 text-right">وقت الموعد</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-xs font-medium leading-4 text-zinc-500">
                  لا توجد مواعيد مطابقة للبحث أو التصفية.
                </td>
              </tr>
            ) : (
              visible.map((appointment) => (
                <tr
                  key={appointment.mrn}
                  className={`border-b border-sky-100 last:border-b-0 ${appointment.rowClass ?? ''}`}
                >
                  <td className="px-2 py-3">
                    <div className="flex items-center justify-end gap-0.5">
                      <button
                        type="button"
                        aria-label="خيارات إضافية للموعد"
                        onClick={() => onAction(`خيارات الموعد: ${appointment.patient}`)}
                        className="flex h-7 w-7 items-center justify-center rounded-sm text-zinc-700 hover:bg-blue-50"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="تفاصيل الملف"
                        onClick={() => onAction(`ملف المريض: ${appointment.patient}`)}
                        className="flex h-7 w-7 items-center justify-center rounded-sm text-zinc-700 hover:bg-blue-50"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>

                  <td className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => onAction(`${appointment.action}: ${appointment.patient}`)}
                      className={`inline-flex w-full items-center justify-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold leading-4 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)] ${appointment.actionClass}`}
                    >
                      <span>{appointment.action}</span>
                      {appointment.actionIcon}
                    </button>
                  </td>

                  <td className="px-3 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-xl px-2 py-0.5 text-xs font-semibold leading-4 ${appointment.statusClass}`}
                    >
                      <span>{appointment.status}</span>
                      <span className={`h-2 w-2 rounded-xl ${appointment.dotClass}`} aria-hidden="true" />
                    </span>
                  </td>

                  <td className="px-3 py-3">
                    <span className="rounded-xs bg-sky-100 px-1 py-0.5 text-[10px] font-semibold leading-4 text-slate-900">
                      {appointment.kind}
                    </span>
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="text-xs font-medium leading-4 text-slate-900">{appointment.doctor}</span>
                      <span className="text-right text-[10px] font-semibold leading-4 text-emerald-700">
                        {appointment.clinic}
                      </span>
                    </div>
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <span className="rounded-xs bg-sky-100 px-1 py-0.5 font-mono text-[10px] font-semibold leading-4 text-zinc-700">
                        {appointment.mrn}
                      </span>
                      <span
                        className={`text-base font-semibold leading-6 text-slate-900 ${
                          appointment.statusKey === 'cancelled' ? 'line-through' : ''
                        }`}
                      >
                        {appointment.patient}
                      </span>
                    </div>
                    <p className="text-right text-[10px] font-semibold leading-4 text-zinc-500">
                      {appointment.contact}
                    </p>
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {appointment.timeNote ? (
                        <span
                          className={`rounded-xs px-1 py-0.5 text-[10px] font-semibold leading-4 ${appointment.timeNoteClass ?? 'text-zinc-500'}`}
                        >
                          {appointment.timeNote}
                        </span>
                      ) : null}
                      {appointment.statusKey === 'waiting' ? (
                        <span className="h-1.5 w-1.5 rounded-xl bg-emerald-700" aria-hidden="true" />
                      ) : null}
                      <span
                        className={`font-mono text-xs font-bold leading-4 ${
                          appointment.timeMuted ? 'text-zinc-500 line-through' : 'text-slate-900'
                        }`}
                      >
                        {appointment.time}
                      </span>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex w-full flex-wrap items-center justify-between gap-3 bg-blue-50 p-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onAction('سيتم عرض الصفحة التالية.')}
            className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1 text-xs font-semibold leading-4 text-zinc-700 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
          >
            التالي
            <ArrowLeft className="h-2 w-2" aria-hidden="true" />
          </button>
          <span className="rounded-lg bg-slate-900 px-3 py-1 font-mono text-xs font-semibold leading-4 text-white">
            1 / 4
          </span>
          <button
            type="button"
            onClick={() => onAction('سيتم عرض الصفحة السابقة.')}
            className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1 text-xs font-semibold leading-4 text-zinc-700 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
          >
            <span>السابق</span>
            <ArrowLeft className="h-2 w-2 rotate-180" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1 text-xs font-semibold leading-4">
          <span className="text-zinc-700">عرض</span>
          <span className="font-mono font-bold text-slate-900">{visible.length}</span>
          <span className="text-zinc-700">من أصل</span>
          <span className="font-mono font-bold text-slate-900">24</span>
          <span className="text-zinc-700">موعداً مجدولاً لليوم</span>
        </div>
      </div>
    </section>
  )
}
