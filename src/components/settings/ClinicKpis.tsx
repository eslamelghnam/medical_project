import { Building2, Layers, ShieldCheck, Stethoscope, Users } from 'lucide-react'

function KpiCard({
  icon,
  iconClass,
  title,
  value,
  unit,
  note,
}: {
  icon: React.ReactNode
  iconClass: string
  title: string
  value: string | number
  unit: string
  note: string
}) {
  return (
    <article className="flex min-w-0 flex-col items-start gap-0.5 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex w-full items-center justify-between gap-2">
        <span className={`flex h-7 w-7 items-center justify-center rounded-sm ${iconClass}`}>{icon}</span>
        <h2 className="text-right text-xs font-semibold leading-4 text-zinc-700">{title}</h2>
      </div>
      <div className="w-full pt-2">
        <div className="flex w-full items-end justify-between gap-2">
          <span className="text-2xl font-bold leading-8 text-slate-900">{value}</span>
          <span className="text-right text-[10px] font-semibold leading-4 text-zinc-700">{unit}</span>
        </div>
        <p className="mt-1 text-right text-[10px] font-semibold leading-4 text-emerald-700">{note}</p>
      </div>
    </article>
  )
}

export type ClinicKpisProps = {
  branches: number
  activeBranches: number
  departments: number
  staff: number
  doctors: number
  loading?: boolean
}

export function ClinicKpis({ branches, activeBranches, departments, staff, doctors, loading = false }: ClinicKpisProps) {
  const shown = (value: number) => (loading ? '—' : value)
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        icon={<Building2 className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />}
        iconClass="bg-blue-50"
        title="الفروع المسجلة"
        value={shown(branches)}
        unit="فرع"
        note={`${shown(activeBranches)} فرع نشط`}
      />
      <KpiCard
        icon={<Layers className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />}
        iconClass="bg-blue-50"
        title="الأقسام"
        value={shown(departments)}
        unit="قسم"
        note="مرتبطة بفروع العيادة"
      />
      <KpiCard
        icon={<Users className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />}
        iconClass="bg-blue-50"
        title="الكوادر المسجلة"
        value={shown(staff)}
        unit="موظف"
        note="من قاعدة البيانات المصرح بها"
      />
      <KpiCard
        icon={<Stethoscope className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />}
        iconClass="bg-teal-200"
        title="الأطباء"
        value={shown(doctors)}
        unit="طبيب"
        note="سجل الأطباء داخل العيادة"
      />
      <KpiCard
        icon={<ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />}
        iconClass="bg-teal-200"
        title="الصلاحيات"
        value={shown(staff)}
        unit="عضوية"
        note="محجوبة بشكل افتراضي ومفروضة على الخادم"
      />
    </div>
  )
}
