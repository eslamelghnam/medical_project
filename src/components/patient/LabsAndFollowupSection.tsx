import { AlertTriangle, CalendarCheck2, FlaskConical } from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

const labFields = [
  {
    title: 'اسم الفحص أو التحليل المطلوب 2:',
    placeholder: 'اكتب اسم فحص إضافي (مثال: تحليل دهون الدم الكامل)...',
    conditions: 'شروط وتعليمات المريض للفحص...',
    urgent: true,
  },
  {
    title: 'اسم الفحص أو التحليل المطلوب 1:',
    placeholder: 'اكتب اسم الفحص (مثال: وظائف كلى شاملة، CBC)...',
    conditions: 'شروط أو تعليمات الفحص (مثال: صيام 10-12 ساعة)...',
    urgent: false,
  },
]

export function LabsAndFollowupSection({ onAction }: { onAction: Announce }) {
  return (
    <section className="rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-right text-[10px] font-semibold leading-4 text-zinc-500">
          مطلوب إجراؤها قبل المراجعة القادمة
        </span>
        <div className="flex items-center gap-1">
          <span className="text-right text-base font-semibold leading-6 text-slate-900">
            الفحوصات والتحاليل المخبرية المطلوبة
          </span>
          <FlaskConical className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
        </div>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 lg:grid-cols-2">
        {labFields.map((field) => (
          <div key={field.title} className="min-w-0 flex-1 rounded-sm bg-blue-50 p-2">
            <div className="flex items-start gap-1">
              <input
                aria-label="كود الفحص"
                placeholder="كود الفحص"
                className="w-20 rounded-xs bg-blue-100 px-1 py-1 text-center font-mono text-[10px] font-bold leading-4 text-zinc-500 outline-none placeholder:text-zinc-500"
              />
              <div className="min-w-0 flex-1">
                <p className="text-right text-[10px] font-bold leading-4 text-slate-900">{field.title}</p>
                <input
                  aria-label={field.title}
                  placeholder={field.placeholder}
                  className="w-full rounded-xs bg-white px-1 py-1.5 text-right text-xs font-medium leading-4 text-zinc-500 outline-none placeholder:text-zinc-500"
                />
              </div>
            </div>
            <div className="mt-1 flex items-center gap-1">
              <input
                aria-label="شروط الفحص"
                placeholder={field.conditions}
                className="min-w-0 flex-1 rounded-xs bg-white px-1 py-1.5 text-right text-xs font-normal leading-4 text-zinc-500 outline-none placeholder:text-zinc-500"
              />
              {field.urgent ? (
                <AlertTriangle className="h-3.5 w-3 text-red-700" aria-hidden="true" />
              ) : (
                <span className="h-3 w-3.5 text-emerald-700" aria-hidden="true">
                  <svg viewBox="0 0 14 14" className="h-full w-full">
                    <path
                      d="M2 7h10M7 2v10"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-sm bg-sky-100 p-1">
        <button
          type="button"
          onClick={() => onAction('سيتم تأكيد حجز الموعد.')}
          className="inline-flex items-center gap-0.5 rounded-sm bg-sky-950 px-2 py-1 text-xs font-semibold leading-4 text-white"
        >
          تأكيد حجز الموعد
          <CalendarCheck2 className="h-2 w-2.5" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <input
            aria-label="ملاحظة الموعد"
            placeholder="ملاحظة الموعد (مثال: بعد أسبوعين لمتابعة قياس الضغط)"
            className="min-w-0 flex-1 rounded-xs bg-white px-2 py-1.5 text-right text-xs font-normal leading-4 text-zinc-500 outline-none placeholder:text-zinc-500"
          />
          <input
            aria-label="الموعد المقترح للمتابعة القادمة"
            placeholder="mm / dd / yyyy"
            className="rounded-xs bg-white px-2 py-1 font-mono text-xs font-normal leading-4 text-slate-900 outline-none placeholder:text-slate-900"
          />
          <span className="text-right text-xs font-semibold leading-4 text-slate-900">
            الموعد المقترح للمتابعة القادمة:
          </span>
          <CalendarCheck2 className="h-5 w-4 text-emerald-700" aria-hidden="true" />
        </div>
      </div>
    </section>
  )
}
