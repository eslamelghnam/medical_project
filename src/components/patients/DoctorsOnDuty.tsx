import type { Announce } from '../doctor/DashboardChrome'

const doctors = [
  {
    initials: 'د.و',
    name: 'د. وليد الزهراني',
    clinic: 'عيادة الأطفال',
    appointments: '7 مواعيد',
    avatarClass: 'bg-blue-950',
  },
  {
    initials: 'د.س',
    name: 'د. سارة الشهري',
    clinic: 'عيادة الجلدية (متاح)',
    appointments: '9 مواعيد',
    avatarClass: 'bg-emerald-700',
  },
  {
    initials: 'د.أ',
    name: 'د. أحمد المنصور',
    clinic: 'عيادة الباطنة (مكتمل 85%)',
    appointments: '12 موعد',
    avatarClass: 'bg-slate-900',
  },
]

export function DoctorsOnDuty({ onAction }: { onAction: Announce }) {
  return (
    <section className="flex w-full flex-col gap-2 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-50 pb-2">
        <div className="text-right">
          <h2 className="text-base font-semibold leading-6 text-slate-900">
            الأطباء المناوبون وجداول العيادات اليوم
          </h2>
        </div>
        <div className="flex items-center gap-1">
          <span className="h-4 w-4 rounded-sm bg-emerald-700" aria-hidden="true" />
          <span className="text-[10px] font-semibold leading-4 text-zinc-500">الخميس، 24 أكتوبر</span>
        </div>
      </div>

      <div className="grid w-full grid-cols-1 gap-2 md:grid-cols-3">
        {doctors.map((doctor) => (
          <button
            key={doctor.name}
            type="button"
            onClick={() => onAction(`تم عرض جدول ${doctor.name}`)}
            className="flex items-center justify-between gap-2 rounded-sm bg-blue-50 p-2 text-right"
          >
            <span className="flex items-center gap-1">
              <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${doctor.avatarClass} text-xs font-semibold leading-4 text-white`}>
                {doctor.initials}
              </span>
              <span className="flex flex-col items-end">
                <span className="text-xs font-semibold leading-4 text-slate-900">{doctor.name}</span>
                <span className="text-[10px] font-semibold leading-4 text-emerald-700">{doctor.clinic}</span>
              </span>
            </span>
            <span className="text-[10px] font-bold leading-4 text-slate-900">{doctor.appointments}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
