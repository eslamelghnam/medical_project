import { Clock3, FileText, Search } from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

const textareaClass =
  'w-full resize-none rounded-sm bg-white px-2 pt-1 text-right text-xs font-normal leading-5 text-zinc-500 outline-none placeholder:text-zinc-500 focus:ring-1 focus:ring-sky-950'

export function ExaminationSection({ onAction }: { onAction: Announce }) {
  return (
    <section className="rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-xs bg-teal-200 px-1 py-0.5 text-[10px] font-semibold leading-4 text-emerald-700">
          جلسة قيد التحرير
        </span>
        <div className="flex items-center gap-1">
          <span className="text-right text-base font-semibold leading-6 text-slate-900">
            كشف اليوم والتقييم السريري (SOAP)
          </span>
          <FileText className="h-4 w-4 text-slate-900" aria-hidden="true" />
        </div>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-3 2xl:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-right text-[10px] font-semibold leading-4 text-zinc-500">
              <Clock3 className="h-3 w-3" aria-hidden="true" />
              المدة: مستمرة منذ 5 أيام
            </span>
            <span className="text-right text-xs font-semibold leading-4 text-zinc-700">
              الشكوى الحالية وأعراض المريض (Subjective)
            </span>
          </div>
          <div className="rounded-sm bg-blue-50 px-2 pb-3.5 pt-2">
            <textarea
              aria-label="الشكوى الحالية وأعراض المريض"
              rows={4}
              placeholder="أدخل الشكوى الحالية وأعراض المريض هنا بالتفصيل (مثل: مدة الأعراض، شدتها، العوامل المحفزة)..."
              className={textareaClass}
            />
          </div>
        </div>

        <div className="flex flex-col gap-0.5">
          <p className="text-right text-xs font-semibold leading-4 text-zinc-700">
            الفحص السريري العضوي (Objective Finding)
          </p>
          <div className="rounded-sm bg-blue-50 px-2 pb-3.5 pt-2">
            <textarea
              aria-label="الفحص السريري العضوي"
              rows={4}
              placeholder="أدخل نتائج الفحص السريري العضوي (الصدر، القلب، البطن، الأطراف، الفحص العصبي، العلامات الموضعية)..."
              className={textareaClass}
            />
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-col gap-0.5">
        <p className="text-right text-xs font-semibold leading-4 text-zinc-700">
          التشخيص الطبي المعتمد (ICD-10 Coding)
        </p>
        <div className="flex flex-wrap items-center gap-1 rounded-sm bg-blue-50 p-1">
          <button
            type="button"
            onClick={() => onAction('سيتم البحث في تصنيف ICD-10.')}
            className="inline-flex items-center gap-0.5 rounded-sm bg-slate-900 px-2 py-1 text-xs font-semibold leading-4 text-white"
          >
            بحث في ICD
            <Search className="h-3 w-3" aria-hidden="true" />
          </button>
          <input
            aria-label="اسم التشخيص الطبي المعتمد"
            placeholder="اكتب اسم التشخيص الطبي المعتمد هنا (مثال: ارتفاع ضغط الدم الأساسي)..."
            className="min-w-0 flex-1 rounded-sm bg-white px-2 py-1.5 text-right text-xs font-normal leading-4 text-zinc-500 outline-none placeholder:text-zinc-500"
          />
          <input
            aria-label="كود ICD-10"
            placeholder="كود ICD-10 (مثال: I10)"
            className="w-36 rounded-sm bg-white p-1 text-center font-mono text-xs font-bold leading-4 text-zinc-500 outline-none placeholder:text-zinc-500"
          />
        </div>
      </div>
    </section>
  )
}
