import { ChevronLeft, FilePlus2, Pencil, Printer } from 'lucide-react'
import type { Navigate } from '../../appRoutes'
import type { Patient } from '../../data/patients'
import type { Announce } from '../doctor/DashboardChrome'

export function MedicalRecordHeader({
  patient,
  onAction,
  onEdit,
  onPrint,
  onAddVisit,
  navigate,
}: {
  patient: Patient
  onAction: Announce
  onEdit: () => void
  onPrint: () => void
  onAddVisit: () => void
  navigate?: Navigate
}) {
  const go = (route: Parameters<Navigate>[0], message: string) => {
    if (navigate) navigate(route)
    else onAction(message)
  }

  return (
    <section className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onAddVisit}
          className="inline-flex items-center gap-1 rounded-sm bg-sky-950 px-3 py-1 text-xs font-semibold leading-4 text-white"
        >
          زيارة جديدة
          <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onPrint}
          className="inline-flex items-center gap-1 rounded-sm bg-blue-50 px-3 py-1 text-xs font-semibold leading-4 text-slate-900"
        >
          طباعة السجل الطبي
          <Printer className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-1 rounded-sm bg-blue-50 px-3 py-1 text-xs font-semibold leading-4 text-slate-900"
        >
          تعديل بيانات المريض
          <Pencil className="h-3 w-3 text-slate-900" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col items-start gap-0.5 text-right">
        <nav aria-label="مسار التنقل" className="flex flex-wrap items-center justify-end gap-1 text-[10px] font-semibold leading-4">
          <button type="button" onClick={() => go('dashboard', 'الرئيسية')} className="text-zinc-700 hover:text-slate-900">
            الرئيسية
          </button>
          <span className="text-zinc-700">/</span>
          <button type="button" onClick={() => go('patients', 'سجل المرضى')} className="text-zinc-700 hover:text-slate-900">
            سجل المرضى
          </button>
          <span className="text-zinc-700">/</span>
          <span className="text-slate-900">السجل الطبي</span>
          <ChevronLeft className="h-3 w-3 text-zinc-700" aria-hidden="true" />
        </nav>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <h1 className="text-2xl font-semibold leading-8 text-slate-900">السجل الطبي للمريض</h1>
          <span className="rounded-xs bg-blue-50 px-1 py-0.5 font-mono text-xs font-bold leading-4 text-slate-900">
            {patient.mrn}
          </span>
          <span className="inline-flex items-center gap-1 rounded-xs bg-teal-200 px-1 py-0.5 text-[10px] font-semibold leading-4 text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-xl bg-emerald-700" aria-hidden="true" />
            {patient.status}
          </span>
        </div>
      </div>
    </section>
  )
}
