import { MessageSquare, Printer, Save } from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

export function RecordActionBar({ onAction }: { onAction: Announce }) {
  return (
    <div className="sticky bottom-0 z-40 flex w-full flex-wrap items-center justify-between gap-2 bg-white/95 px-4 py-1 shadow-[0px_-4px_16px_0px_rgba(0,0,0,0.06)] backdrop-blur-md sm:px-6 lg:px-8 2xl:px-10">
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => onAction('سيتم حفظ الكشف وإصدار الروشتة.')}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-4 py-1 text-xs font-semibold leading-4 text-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
        >
          حفظ الكشف وإصدار الروشتة 🖨️
          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onAction('سيتم إرسال SMS للمريض.')}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-3 py-1 text-xs font-semibold leading-4 text-emerald-700"
        >
          إرسال SMS للمريض
          <MessageSquare className="h-4 w-3 text-emerald-700" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onAction('سيتم حفظ الكشف كمسودة.')}
          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1 text-xs font-semibold leading-4 text-zinc-700"
        >
          حفظ كمسودة
          <Save className="h-3.5 w-3.5 text-zinc-700" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-right font-mono text-[10px] font-semibold leading-4 text-zinc-500">
          رقم الزيارة: #VIS-2024-8840
        </span>
        <div className="flex items-center gap-1">
          <span className="text-right text-xs font-normal leading-4 text-zinc-700">
            قيد التوثيق المباشر بواسطة د. أحمد المنصور
          </span>
          <span className="text-right text-xs font-bold leading-4 text-slate-900">حالة الزيارة:</span>
          <span className="h-2.5 w-2.5 rounded-xl bg-emerald-700" aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}
