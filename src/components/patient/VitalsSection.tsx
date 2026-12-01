import { Activity, HeartPulse, Ruler, Scale } from 'lucide-react'

const inputClass =
  'h-8 w-full rounded-xs bg-white px-1 text-center text-xs font-bold text-zinc-500 outline-none placeholder:text-zinc-500 focus:ring-1 focus:ring-sky-950'

function VitalBox({
  icon,
  label,
  children,
  footer,
}: {
  icon: React.ReactNode
  label: string
  children: React.ReactNode
  footer: string
}) {
  return (
    <div className="rounded-sm bg-blue-50 px-2 py-2">
      <div className="flex items-center justify-between">
        <span className="text-emerald-700">{icon}</span>
        <span className="text-right text-[10px] font-medium leading-4 text-zinc-700">{label}</span>
      </div>
      <div className="pt-0.5">{children}</div>
      <p className="text-right text-[10px] font-semibold leading-4 text-zinc-500">{footer}</p>
    </div>
  )
}

export function VitalsSection() {
  return (
    <section className="rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex items-center justify-between gap-2 pb-1">
        <span className="text-right text-[10px] font-semibold leading-4 text-zinc-500">
          تم القياس 09:15 ص
        </span>
        <div className="flex items-center gap-1">
          <span className="text-right text-base font-semibold leading-6 text-slate-900">
            المؤشرات الحيوية المسجلة
          </span>
          <Activity className="h-3.5 w-4 text-emerald-700" aria-hidden="true" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-4">
        <VitalBox
          icon={<HeartPulse className="h-3.5 w-2.5" aria-hidden="true" />}
          label="ضغط الدم (mmHg)"
          footer="المعدل الطبيعي: 120/80"
        >
          <div className="flex items-center gap-0.5">
            <input aria-label="الضغط الانبساطي" placeholder="انبساطي" className={inputClass} />
            <span className="text-right text-xs font-bold leading-5 text-zinc-500">/</span>
            <input aria-label="الضغط الانقباضي" placeholder="انقباضي" className={inputClass} />
          </div>
        </VitalBox>

        <VitalBox
          icon={<HeartPulse className="h-3.5 w-3" aria-hidden="true" />}
          label="النبض (ن/د)"
          footer="المعدل: 60 - 100"
        >
          <input aria-label="النبض" placeholder="— ن/د" className={`${inputClass} font-mono`} />
        </VitalBox>

        <VitalBox
          icon={<Scale className="h-3 w-3" aria-hidden="true" />}
          label="الوزن الحالي (كجم)"
          footer="مقارنة بآخر زيارة"
        >
          <input aria-label="الوزن الحالي" placeholder="— كجم" className={`${inputClass} font-mono`} />
        </VitalBox>

        <VitalBox
          icon={<Ruler className="h-3 w-1.5" aria-hidden="true" />}
          label="الطول / كتلة الجسم"
          footer="المؤشر الطبيعي: 18.5 - 24.9"
        >
          <div className="flex items-center gap-0.5">
            <input aria-label="كتلة الجسم" placeholder="— BMI" className={`${inputClass} font-mono`} />
            <input aria-label="الطول" placeholder="— سم" className={`${inputClass} font-mono`} />
          </div>
        </VitalBox>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 rounded-sm bg-blue-50 p-1">
        <svg viewBox="0 0 80 24" className="h-6 w-20" aria-hidden="true">
          <polyline
            points="2,18 22,12 42,9 62,6 78,5"
            fill="none"
            stroke="#047857"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="78" cy="5" r="3" fill="#047857" />
        </svg>
        <div className="text-right">
          <p className="text-[10px] font-semibold leading-4 text-zinc-500">
            مخطط الضغط (آخر 3 زيارات)
          </p>
          <p className="font-mono text-xs font-semibold leading-4 text-slate-900">
            142/90 ➔ 138/86 ➔ 135/85
          </p>
        </div>
      </div>
    </section>
  )
}
