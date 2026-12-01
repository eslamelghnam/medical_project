import { CalendarPlus, UserPlus } from 'lucide-react'
import type { Navigate } from '../../appRoutes'
import type { Announce } from '../doctor/DashboardChrome'

export function PatientsHeader({
  onAction,
  navigate,
}: {
  onAction: Announce
  navigate: Navigate
}) {
  return (
    <section className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('record')}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-950 px-3 py-2 text-xs font-semibold leading-4 text-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
        >
          إضافة مريض جديد
          <UserPlus className="h-4 w-3 text-white" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onAction('سيتم فتح نموذج حجز موعد جديد.')}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-3 py-2 text-xs font-semibold leading-4 text-slate-900 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
        >
          حجز موعد جديد
          <CalendarPlus className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col items-start gap-0.5 text-right">
        <div className="flex flex-wrap items-center justify-end gap-1 text-[10px] font-semibold leading-4">
          <span className="text-slate-900">سجل المرضى والمواعيد</span>
          <span className="text-zinc-700">/</span>
          <span className="text-zinc-700">الرئيسية</span>
        </div>
        <h1 className="text-2xl font-semibold leading-8 text-slate-900">إدارة المرضى والمواعيد</h1>
      </div>
    </section>
  )
}
