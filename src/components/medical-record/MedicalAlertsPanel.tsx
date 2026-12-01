import { AlertTriangle, HeartPulse, ShieldAlert } from 'lucide-react'
import type { Patient } from '../../data/patients'

function AlertList({
  title,
  items,
  icon: Icon,
  tone,
}: {
  title: string
  items: string[]
  icon: typeof AlertTriangle
  tone: 'danger' | 'warning' | 'success'
}) {
  const containerClass =
    tone === 'danger'
      ? 'border-rose-200 bg-rose-50/70'
      : tone === 'warning'
        ? 'border-amber-200 bg-amber-50/70'
        : 'border-emerald-200 bg-emerald-50/70'

  const textClass =
    tone === 'danger' ? 'text-red-800' : tone === 'warning' ? 'text-amber-900' : 'text-emerald-800'

  return (
    <div className={`rounded-sm border p-2 ${containerClass}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className={`text-right text-xs font-bold leading-4 ${textClass}`}>{title}</h3>
        <Icon className={`h-4 w-4 ${textClass}`} aria-hidden="true" />
      </div>
      <ul className="mt-1 flex flex-col gap-1">
        {items.length > 0 ? (
          items.map((item) => (
            <li key={item} className={`flex items-start gap-1 text-right text-[10px] font-medium leading-4 ${textClass}`}>
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-xl bg-current" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))
        ) : (
          <li className="text-right text-[10px] font-medium leading-4 text-zinc-500">لا توجد سجلات مسجلة.</li>
        )}
      </ul>
    </div>
  )
}

export function MedicalAlertsPanel({
  patient,
  compact = false,
}: {
  patient: Patient
  compact?: boolean
}) {
  return (
    <section className="flex w-full flex-col gap-2 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-50 pb-2">
        <div className="flex items-center gap-1">
          <span className="h-4 w-4 rounded-sm bg-red-700" aria-hidden="true" />
          <h2 className="text-base font-semibold leading-6 text-slate-900">التنبيهات الطبية</h2>
        </div>
        <p className="text-right text-[10px] font-semibold leading-4 text-zinc-500">
          معلومات يجب على الطبيب مراجعتها قبل بدء الكشف
        </p>
      </div>

      <div className={`grid w-full grid-cols-1 gap-2 ${compact ? '' : 'md:grid-cols-3'}`}>
        <AlertList title="الحساسية المعروفة" items={patient.allergies} icon={AlertTriangle} tone="danger" />
        <AlertList title="الأمراض المزمنة" items={patient.chronicConditions} icon={HeartPulse} tone="warning" />
        <AlertList title="تحذيرات طبية حرجة" items={patient.alerts} icon={ShieldAlert} tone="danger" />
      </div>
    </section>
  )
}
