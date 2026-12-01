import {
  AlertTriangle,
  CalendarClock,
  HeartPulse,
  Pill,
  Stethoscope,
  TriangleAlert,
} from 'lucide-react'
import type { Patient } from '../../data/patients'

function SummaryCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  icon: typeof Stethoscope
  tone?: 'default' | 'danger' | 'success'
}) {
  const toneClass =
    tone === 'danger'
      ? 'border-rose-200 bg-rose-50'
      : tone === 'success'
        ? 'border-emerald-200 bg-emerald-50'
        : 'border-blue-100 bg-white'

  const iconClass =
    tone === 'danger' ? 'text-red-700' : tone === 'success' ? 'text-emerald-700' : 'text-sky-950'

  return (
    <article className={`flex min-w-0 flex-col gap-1 rounded-lg border p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)] ${toneClass}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-right text-[10px] font-semibold leading-4 text-zinc-500">{label}</span>
        <Icon className={`h-4 w-4 ${iconClass}`} aria-hidden="true" />
      </div>
      <p className={`text-right text-lg font-bold leading-6 ${iconClass}`}>{value}</p>
      {hint ? <p className="truncate text-right text-[10px] font-medium leading-4 text-zinc-600">{hint}</p> : null}
    </article>
  )
}

export function RecordSummaryCards({ patient }: { patient: Patient }) {
  const currentMedications = patient.medications.filter((item) => item.status === 'حالي').length

  return (
    <section aria-label="الملخص الطبي" className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
      <SummaryCard
        label="إجمالي الزيارات السابقة"
        value={String(patient.visitsCount)}
        hint="زيارة مسجلة في الملف"
        icon={Stethoscope}
      />
      <SummaryCard
        label="آخر زيارة"
        value={patient.lastVisit}
        hint="آخر تحديث سريري"
        icon={CalendarClock}
      />
      <SummaryCard
        label="الأمراض المزمنة"
        value={String(patient.chronicConditions.length)}
        hint={patient.chronicConditions[0]}
        icon={HeartPulse}
        tone="success"
      />
      <SummaryCard
        label="الحساسية الدوائية المعروفة"
        value={String(patient.allergies.length)}
        hint={patient.allergies[0]}
        icon={AlertTriangle}
        tone="danger"
      />
      <SummaryCard
        label="الأدوية الحالية"
        value={String(currentMedications)}
        hint="أدوية فعّالة في الروشتة"
        icon={Pill}
      />
      <SummaryCard
        label="تنبيهات طبية مهمة"
        value={String(patient.alerts.length)}
        hint="تتطلب مراجعة الطبيب"
        icon={TriangleAlert}
        tone="danger"
      />
    </section>
  )
}
