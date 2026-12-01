import {
  AlertTriangle,
  Clock3,
  FilePlus2,
  Printer,
  UserRound,
} from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

export function PatientHeader({ onAction }: { onAction: Announce }) {
  return (
    <section className="rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onAction('سيتم فتح نموذج زيارة جديدة.')}
            className="inline-flex items-center gap-1 rounded-sm bg-sky-950 px-3 py-1 text-xs font-semibold leading-4 text-white"
          >
            زيارة جديدة
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onAction('سيتم طباعة تقرير المريض.')}
            className="inline-flex items-center gap-1 rounded-sm bg-blue-50 px-3 py-1 text-xs font-semibold leading-4 text-slate-900"
          >
            طباعة التقرير
            <Printer className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="rounded-xs bg-teal-200 px-1 py-0.5 text-[10px] font-semibold leading-4 text-emerald-700">
                تأمين التعاونية (VIP)
              </span>
              <span className="rounded-xs bg-blue-50 px-1 py-0.5 font-mono text-xs font-bold leading-4 text-slate-900">
                #9201
              </span>
              <span className="text-2xl font-semibold leading-8 text-slate-900">
                طارق عبد الرحمن الهاشمي
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-0.5">
              <span className="flex items-center gap-0.5">
                <span className="font-mono text-xs font-medium leading-4 text-zinc-700">0551234567</span>
                <span className="text-xs font-semibold leading-4 text-zinc-500">الهاتف:</span>
              </span>
              <span className="text-xs font-normal leading-4 text-neutral-300">•</span>
              <span className="flex items-center gap-0.5">
                <span className="font-mono text-xs font-bold leading-4 text-red-700">O+</span>
                <span className="text-xs font-semibold leading-4 text-zinc-500">فصيلة الدم:</span>
              </span>
              <span className="text-xs font-normal leading-4 text-neutral-300">•</span>
              <span className="flex items-center gap-0.5">
                <span className="text-xs font-semibold leading-4 text-slate-900">48 سنة (ذكر)</span>
                <span className="text-xs font-semibold leading-4 text-zinc-500">العمر/الجنس:</span>
              </span>
              <span className="text-xs font-normal leading-4 text-neutral-300">•</span>
              <span className="flex items-center gap-0.5">
                <span className="font-mono text-xs font-medium leading-4 text-zinc-700">1089345210</span>
                <span className="text-xs font-semibold leading-4 text-zinc-500">الهوية:</span>
              </span>
            </div>
          </div>

          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-100">
            <UserRound className="h-5 w-5 text-sky-950" aria-hidden="true" />
            <span className="absolute bottom-1.5 right-1.5 h-3.5 w-3.5 rounded-xl bg-emerald-700 shadow-[0_0_0_2px_white]" />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <div className="flex min-w-36 flex-1 items-center justify-end gap-1">
          <span className="text-[10px] font-semibold leading-4 text-zinc-500">
            آخر تحديث للملف: اليوم 09:30 ص
          </span>
          <Clock3 className="h-2.5 w-3 text-zinc-500" aria-hidden="true" />
        </div>

        <span className="inline-flex items-center gap-0.5 rounded-sm bg-sky-100 px-2 py-0.5">
          <span className="h-1.5 w-1.5 rounded-xl bg-zinc-500" aria-hidden="true" />
          <span className="text-xs font-semibold leading-4 text-slate-900">
            اضطراب دهون الدم (Triglycerides)
          </span>
        </span>

        <span className="inline-flex items-center gap-0.5 rounded-sm bg-sky-100 px-2 py-0.5">
          <span className="h-1.5 w-1.5 rounded-xl bg-red-700" aria-hidden="true" />
          <span className="text-xs font-semibold leading-4 text-slate-900">
            ارتفاع ضغط الدم (مرحلة 1)
          </span>
        </span>

        <span className="inline-flex items-center gap-1 rounded-sm bg-rose-200 px-2 py-0.5">
          <AlertTriangle className="h-3.5 w-3 text-red-700" aria-hidden="true" />
          <span className="text-xs font-bold leading-4 text-red-800">بنسلين (Penicillin)</span>
          <span className="text-xs font-semibold leading-4 text-red-800">تحذير حساسية مفرطة:</span>
        </span>
      </div>
    </section>
  )
}
