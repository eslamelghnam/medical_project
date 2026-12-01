import { Pencil, Pill, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

const inputClass =
  'w-full rounded-xs bg-white px-2 py-1.5 text-right text-xs font-medium leading-4 text-zinc-500 outline-none placeholder:text-zinc-500'

const smallInputClass =
  'w-full rounded-xs bg-white px-1 py-1 text-center text-[10px] font-semibold leading-4 text-zinc-500 outline-none placeholder:text-zinc-500'

function ActionIcons() {
  return (
    <div className="flex items-center justify-end gap-0.5 px-1">
      <button type="button" aria-label="تعديل الدواء" className="text-zinc-500">
        <Pencil className="h-2.5 w-3" aria-hidden="true" />
      </button>
      <button type="button" aria-label="حذف الدواء" className="text-zinc-500">
        <Trash2 className="h-3 w-2.5" aria-hidden="true" />
      </button>
    </div>
  )
}

export function PrescriptionSection({ onAction }: { onAction: Announce }) {
  return (
    <section className="rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onAction('سيتم إضافة دواء جديد للروشتة.')}
          className="inline-flex items-center gap-0.5 rounded-sm bg-blue-50 px-2 py-0.5 text-xs font-semibold leading-4 text-emerald-700"
        >
          إضافة دواء جديد
          <Plus className="h-2.5 w-2.5" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-1">
          <span className="text-right text-base font-semibold leading-6 text-slate-900">
            الروشتة الإلكترونية الحالية (e-Prescription)
          </span>
          <Pill className="h-4 w-5 text-emerald-700" aria-hidden="true" />
        </div>
      </div>

      <div className="mt-2 overflow-x-auto rounded-sm">
        <table className="w-full min-w-[560px] table-fixed border-collapse text-right">
          <colgroup>
            <col className="w-14" />
            <col className="w-32" />
            <col className="w-28" />
            <col className="w-36" />
            <col className="w-44" />
          </colgroup>
          <thead>
            <tr className="bg-blue-50 text-xs font-bold leading-4 text-zinc-700">
              <th scope="col" className="p-1 text-right">إجراءات</th>
              <th scope="col" className="p-1 text-right">إعادة الصرف</th>
              <th scope="col" className="p-1 text-right">المدة</th>
              <th scope="col" className="p-1 text-right">الجرعة وتكرار التناول</th>
              <th scope="col" className="p-1 text-right">اسم الدواء والتركيز</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="py-2">
                <ActionIcons />
              </td>
              <td className="px-1 py-2">
                <input aria-label="مرات الصرف" placeholder="مرات الصرف (مثال: 2x)" className={smallInputClass} />
              </td>
              <td className="px-1 py-1.5">
                <input aria-label="مدة الدواء" placeholder="المدة (مثال: 30 يوماً)" className={inputClass} />
              </td>
              <td className="px-1 py-1.5">
                <input
                  aria-label="الجرعة وتكرار التناول"
                  placeholder="الجرعة (مثال: قرص واحد صباحاً بعد الإفطار)"
                  className={smallInputClass}
                />
              </td>
              <td className="px-1 py-1.5">
                <input
                  aria-label="اسم الدواء والتركيز"
                  placeholder="اسم الدواء والتركيز (مثال: Amlodipine 5mg)"
                  className={inputClass}
                />
              </td>
            </tr>
            <tr className="border-t border-blue-50">
              <td className="py-2">
                <ActionIcons />
              </td>
              <td className="px-1 py-2">
                <input aria-label="الصرف" placeholder="الصرف..." className={smallInputClass} />
              </td>
              <td className="px-1 py-1.5">
                <input aria-label="المدة" placeholder="المدة..." className={inputClass} />
              </td>
              <td className="px-1 py-1.5">
                <input
                  aria-label="الجرعة وتكرار التناول الإضافية"
                  placeholder="الجرعة وتكرار التناول..."
                  className={smallInputClass}
                />
              </td>
              <td className="px-1 py-1.5">
                <input
                  aria-label="اسم دواء إضافي"
                  placeholder="اسم دواء إضافي إن وجد..."
                  className={inputClass}
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-sm bg-blue-50 p-1">
        <span className="font-mono text-[10px] font-semibold leading-4 text-zinc-500">وصفات طبية</span>
        <div className="flex items-center gap-1">
          <span className="text-right text-[10px] font-semibold leading-4 text-zinc-700">
            فحص التعارضات الدوائية غير متصل حالياً؛ لا تُستخدم هذه العبارة لتقرير السلامة.
          </span>
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
        </div>
      </div>
    </section>
  )
}
