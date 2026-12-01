import { CalendarDays, ClipboardList } from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

type Visit = {
  badge: string
  badgeClass: string
  date: string
  summary: string
  id: string
  doctor: string
  highlighted?: boolean
}

const visits: Visit[] = [
  {
    badge: 'مستقر',
    badgeClass: 'bg-teal-200 text-emerald-700',
    date: '15 سبتمبر 2024',
    summary: 'فحص دوري وضبط جرعة خافض الضغط',
    id: '#VIS-4821',
    doctor: 'د. أحمد المنصور',
    highlighted: true,
  },
  {
    badge: 'تم الشفاء',
    badgeClass: 'bg-sky-100 text-zinc-700',
    date: '02 يونيو 2024',
    summary: 'وعكة صحية موسمية والتهاب شعبي حاد، تم صرف مضاد وموسع للشعب.',
    id: '#VIS-3902',
    doctor: 'د. سارة الشهري',
  },
  {
    badge: 'أرشيف',
    badgeClass: 'bg-sky-100 text-zinc-700',
    date: '10 يناير 2024',
    summary: 'فتح ملف جديد، فحوصات شاملة، ورصد أولي لارتفاع ضغط الدم.',
    id: '#VIS-1104',
    doctor: 'د. أحمد المنصور',
  },
]

export function VisitHistorySection({ onAction }: { onAction: Announce }) {
  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <div className="flex items-center justify-between gap-2 pb-1">
          <span className="text-right text-[10px] font-semibold leading-4 text-emerald-700">
            3 زيارات مسجلة
          </span>
          <div className="flex items-center gap-1">
            <span className="text-right text-base font-semibold leading-6 text-slate-900">
              سجل الزيارات السابقة
            </span>
            <CalendarDays className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {visits.map((visit) => (
            <article
              key={visit.id}
              className={`rounded-sm p-1 ${visit.highlighted ? 'bg-blue-50' : 'bg-white'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-right text-xs font-bold leading-4 ${visit.badgeClass.split(' ')[1]}`}
                >
                  {visit.date}
                </span>
                <span className={`rounded-xs px-1 py-0.5 text-[10px] font-semibold leading-4 ${visit.badgeClass}`}>
                  {visit.badge}
                </span>
              </div>
              <p className="text-right text-xs font-normal leading-4 text-slate-900">{visit.summary}</p>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-right text-[10px] font-semibold leading-4 text-zinc-500">
                  {visit.doctor}
                </span>
                <span className="font-mono text-xs font-medium leading-4 text-zinc-500">{visit.id}</span>
              </div>
            </article>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onAction('سيتم عرض الأرشيف الطبي بالكامل.')}
          className="mt-2 w-full rounded-sm bg-sky-100 py-1 text-center text-[10px] font-semibold leading-4 text-slate-900"
        >
          عرض الأرشيف الطبي بالكامل (PDF)
        </button>
      </section>

      <section className="flex items-start gap-1 rounded-lg bg-blue-100 p-2">
        <div className="min-w-0 flex-1">
          <p className="text-right text-xs font-bold leading-4 text-slate-900">
            توصية الطبيب والملاحظات السريرية للمريض:
          </p>
          <div className="mt-1 overflow-hidden rounded-sm bg-white p-1">
            <p className="text-right text-xs font-normal leading-5 text-zinc-500">
              أدخل تعليمات المتابعة وتوصيات نمط الحياة للمريض هنا (مثال:
              <br />
              تقليل الأملاح، ممارسة المشي، حمية غذائية)...
            </p>
          </div>
        </div>
        <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
      </section>
    </div>
  )
}
