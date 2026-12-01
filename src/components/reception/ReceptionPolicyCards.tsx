import { AlertTriangle, Phone, ShieldCheck } from 'lucide-react'

const policies = [
  {
    title: 'التواصل الداخلي للطوارئ',
    icon: <Phone className="h-4 w-3.5 text-slate-900" aria-hidden="true" />,
    iconClass: 'bg-sky-100',
    content: (
      <p className="text-right text-xs font-normal leading-4 text-zinc-700">
        تحويلة تمريض الطوارئ: <span className="font-mono font-bold text-slate-900">400</span> | غرفة الفرز الأولي:{' '}
        <span className="font-mono font-bold text-slate-900">101</span>
      </p>
    ),
  },
  {
    title: 'فترة السماح بالانتظار',
    icon: <AlertTriangle className="h-4 w-3.5 text-emerald-700" aria-hidden="true" />,
    iconClass: 'bg-teal-200',
    content: (
      <p className="text-right text-xs font-normal leading-4 text-zinc-700">
        في حال تأخر المريض أكثر من 15 دقيقة عن موعده، يرجى التنسيق مع العيادة قبل تسجيل الدخول.
      </p>
    ),
  },
  {
    title: 'سياسة التحقق من الهوية',
    icon: <ShieldCheck className="h-4 w-4 text-slate-900" aria-hidden="true" />,
    iconClass: 'bg-blue-100',
    content: (
      <p className="text-right text-xs font-normal leading-4 text-zinc-700">
        يجب مطابقة بطاقة الهوية الوطنية أو الإقامة عند أول زيارة للمريض وتحديث العنوان الوطني.
      </p>
    ),
  },
]

export function ReceptionPolicyCards() {
  return (
    <section className="grid w-full grid-cols-1 gap-3 md:grid-cols-3">
      {policies.map((policy) => (
        <article
          key={policy.title}
          className="flex items-start justify-between gap-2 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
        >
          <div className="min-w-0 flex-1 text-right">
            <h2 className="text-base font-semibold leading-6 text-slate-900">{policy.title}</h2>
            <div className="pt-0.5">{policy.content}</div>
          </div>
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${policy.iconClass}`}
          >
            {policy.icon}
          </span>
        </article>
      ))}
    </section>
  )
}
