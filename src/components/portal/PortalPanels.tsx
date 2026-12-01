import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Droplets,
  FileSearch,
  FileText,
  FlaskConical,
  MessageCircle,
  Pill,
  Printer,
  SearchX,
  Send,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react'
import type {
  PortalData,
  PortalLabResult,
  PortalPrescription,
} from '../../data/patientPortal'

type PanelProps = {
  data: PortalData
  onAction: (message: string) => void
  onSendMessage?: (input: { subject: string; body: string }) => Promise<void>
}

const emptyStateClass = 'flex flex-col items-center gap-2 px-4 py-12 text-center'

function statusBadgeClass(status: PortalPrescription['status']): string {
  if (status === 'active') return 'bg-teal-200 text-emerald-700'
  if (status === 'completed') return 'bg-blue-100 text-zinc-700'
  return 'bg-rose-200 text-red-800'
}

function labBadgeClass(status: PortalLabResult['statusKey']): string {
  if (status === 'normal') return 'bg-teal-200 text-emerald-700'
  if (status === 'abnormal' || status === 'critical') return 'bg-rose-200 text-red-800'
  return 'bg-amber-100 text-amber-800'
}

export function OverviewPanel({ data, onAction }: PanelProps) {
  const { patient, appointment, prescriptions } = data
  const allergies = patient.allergies.filter((item) => !item.includes('لا توجد'))
  const hasAllergy = allergies.length > 0
  const activePrescriptions = prescriptions.filter((item) => item.status === 'active').length
  const activeDiagnosis = patient.diagnoses.find((item) => item.status === 'نشط')
  const planStatus = activePrescriptions
    ? 'خطة علاجية فعالة'
    : activeDiagnosis
      ? 'تحت المتابعة الطبية'
      : 'لا توجد خطة علاجية مسجلة'
  const planDetail = activePrescriptions
    ? `${activePrescriptions} دواء فعّال في الخطة الحالية`
    : activeDiagnosis
      ? activeDiagnosis.name
      : 'لم يتم تسجيل خطة علاجية حالية'
  const instruction = data.instructions[0]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="فصيلة الدم الموثقة"
          value={patient.bloodType || 'غير مسجل'}
          valueClass="text-slate-900 text-2xl"
          icon={Droplets}
          iconClass="bg-sky-100 text-emerald-700"
        />
        <SummaryCard
          label="الحساسية المسجلة في الملف"
          value={hasAllergy ? allergies.join('، ') : 'لا توجد حساسية مسجلة'}
          valueClass={hasAllergy ? 'text-red-700 text-base' : 'text-emerald-700 text-base'}
          icon={AlertTriangle}
          iconClass={hasAllergy ? 'bg-rose-200 text-red-800' : 'bg-teal-200 text-emerald-700'}
          warning={hasAllergy}
        />
        <SummaryCard
          label="الموعد القادم للمتابعة"
          value={appointment?.dateLabel ?? 'لا توجد مواعيد مجدولة'}
          valueClass="text-slate-900 text-base"
          detail={appointment ? appointment.clinicLabel : 'لا يوجد موعد مسجل'}
          icon={CalendarDays}
          iconClass="bg-sky-100 text-emerald-700"
        />
        <SummaryCard
          label="حالة الخطة العلاجية"
          value={planStatus}
          valueClass="text-emerald-700 text-base"
          detail={planDetail}
          icon={CheckCircle2}
          iconClass="bg-teal-200 text-emerald-700"
        />
      </div>

      {instruction ? (
        <section className="overflow-hidden rounded-lg bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 px-4 py-3">
            <div className="text-right">
              <h3 className="text-base font-bold leading-6 text-slate-900">{instruction.title}</h3>
              <p className="mt-0.5 text-[11px] leading-4 text-zinc-600">
                {instruction.physician} • {instruction.date}
              </p>
            </div>
            <span className="rounded-sm bg-white px-2 py-0.5 text-[10px] font-semibold leading-4 text-emerald-700">
              صادرة عن زيارة موقعة
            </span>
          </div>
          <div className="space-y-4 p-4">
            <p className="whitespace-pre-line text-right text-sm font-normal leading-7 text-slate-900">
              {instruction.text}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-emerald-700">
                {instruction.protocol && (
                  <span className="inline-flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {instruction.protocol}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  توقيع معتمد: {instruction.signature}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onAction('سيتم طباعة تعليمات الطبيب.')}
                className="inline-flex items-center gap-1 rounded-sm bg-blue-50 px-3 py-1.5 text-xs font-semibold text-slate-900"
              >
                طباعة التوجيه
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className={emptyStateClass}>
          <FileSearch className="h-6 w-6 text-zinc-400" aria-hidden="true" />
          <p className="text-xs font-medium text-zinc-600">لا توجد تعليمات موقعة في ملفك الطبي.</p>
        </div>
      )}
    </div>
  )
}

function SummaryCard({
  label,
  value,
  detail,
  valueClass,
  icon: Icon,
  iconClass,
  warning,
}: {
  label: string
  value: string
  detail?: string
  valueClass: string
  icon: typeof Droplets
  iconClass: string
  warning?: boolean
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-lg p-3 ${
        warning ? 'bg-rose-200/40' : 'bg-blue-50'
      }`}
    >
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 text-right">
        <p className={`text-[10px] font-semibold leading-4 ${warning ? 'text-red-800' : 'text-zinc-700'}`}>
          {label}
        </p>
        <p className={`mt-0.5 font-semibold leading-6 ${valueClass}`}>{value}</p>
        {detail && <p className="mt-0.5 text-[10px] font-medium leading-4 text-zinc-600">{detail}</p>}
      </div>
    </div>
  )
}

export function PrescriptionsPanel({ data }: PanelProps) {
  const [expanded, setExpanded] = useState<string | null>(null)

  return (
    <section className="overflow-hidden rounded-lg bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 px-4 py-3">
        <div className="text-right">
          <h3 className="text-base font-semibold leading-6 text-slate-900">الوصفات الطبية (موقعة)</h3>
          <p className="mt-0.5 text-[11px] leading-4 text-zinc-600">
            للقراءة والطباعة فقط — لا يمكن تعديل الوصفات من بوابة المريض.
          </p>
        </div>
        <span className="rounded-sm bg-white px-2 py-0.5 text-xs font-semibold text-zinc-700">
          {data.prescriptions.length} وصفة
        </span>
      </div>

      {data.prescriptions.length === 0 ? (
        <div className={emptyStateClass}>
          <Pill className="h-6 w-6 text-zinc-400" aria-hidden="true" />
          <p className="text-xs font-medium text-zinc-600">لا توجد وصفات موقعة في ملفك.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-right text-xs">
            <thead>
              <tr className="bg-blue-50/60 text-zinc-700">
                <th className="px-3 py-2 font-semibold">الدواء</th>
                <th className="px-3 py-2 font-semibold">الجرعة</th>
                <th className="px-3 py-2 font-semibold">التكرار</th>
                <th className="px-3 py-2 font-semibold">المدة</th>
                <th className="px-3 py-2 font-semibold">الطبيب المعالج</th>
                <th className="px-3 py-2 font-semibold">التاريخ</th>
                <th className="px-3 py-2 font-semibold">الحالة</th>
                <th className="px-3 py-2 font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {data.prescriptions.map((item) => (
                <PrescriptionRow
                  key={item.id}
                  item={item}
                  expanded={expanded === item.id}
                  onToggle={() => setExpanded((current) => (current === item.id ? null : item.id))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function PrescriptionRow({
  item,
  expanded,
  onToggle,
}: {
  item: PortalPrescription
  expanded: boolean
  onToggle: () => void
}) {
  return (
    <>
      <tr className="border-t border-slate-100 align-middle">
        <td className="px-3 py-2.5 font-semibold text-slate-900">{item.name}</td>
        <td className="px-3 py-2.5 text-zinc-700">{item.dosage}</td>
        <td className="px-3 py-2.5 text-zinc-700">{item.frequency}</td>
        <td className="px-3 py-2.5 font-mono text-zinc-700" dir="rtl">{item.duration}</td>
        <td className="px-3 py-2.5 text-zinc-700">{item.physician}</td>
        <td className="px-3 py-2.5 font-mono text-zinc-700" dir="ltr">{item.prescribedAt}</td>
        <td className="px-3 py-2.5">
          <span className={`rounded-xl px-2 py-0.5 text-[11px] font-semibold leading-4 ${statusBadgeClass(item.status)}`}>
            {item.statusLabel}
          </span>
        </td>
        <td className="px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 rounded-sm bg-blue-50 px-2 py-1 text-[11px] font-semibold text-slate-900"
            >
              تفاصيل
              <ChevronDown className={`h-3 w-3 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              aria-label={`طباعة وصفة ${item.name}`}
              className="rounded-sm bg-slate-100 p-1.5 text-slate-900 hover:bg-slate-200"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="border-t border-slate-100 bg-blue-50/40">
          <td colSpan={8} className="px-4 py-3 text-right text-xs leading-5 text-zinc-700">
            <span className="font-semibold text-slate-900">حالة الوصفة: </span>
            {item.approved ? `موقعة من ${item.physician} بتاريخ ${item.prescribedAt}` : 'غير معتمدة'}
            <span className="mt-1 block font-mono text-[10px] text-zinc-500" dir="ltr">{item.id}</span>
          </td>
        </tr>
      )}
    </>
  )
}

export function LabsPanel({ data }: PanelProps) {
  const [expanded, setExpanded] = useState<string | null>(null)

  return (
    <section className="overflow-hidden rounded-lg bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 px-4 py-3">
        <div className="text-right">
          <h3 className="text-base font-semibold leading-6 text-slate-900">نتائج التحاليل</h3>
          <p className="mt-0.5 text-[11px] leading-4 text-zinc-600">
            تُعرض النتائج الموثقة فقط؛ النتائج الأولية والتصحيحات غير الموثقة لا تظهر هنا.
          </p>
        </div>
        <span className="rounded-sm bg-white px-2 py-0.5 text-xs font-semibold text-zinc-700">
          {data.labs.length} نتيجة
        </span>
      </div>

      {data.labs.length === 0 ? (
        <div className={emptyStateClass}>
          <FlaskConical className="h-6 w-6 text-zinc-400" aria-hidden="true" />
          <p className="text-xs font-medium text-zinc-600">لا توجد نتائج تحاليل مسجلة في ملفك.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-right text-xs">
            <thead>
              <tr className="bg-blue-50/60 text-zinc-700">
                <th className="px-3 py-2 font-semibold">الفحص</th>
                <th className="px-3 py-2 font-semibold">النتيجة</th>
                <th className="px-3 py-2 font-semibold">الوحدة</th>
                <th className="px-3 py-2 font-semibold">المدى المرجعي</th>
                <th className="px-3 py-2 font-semibold">التاريخ</th>
                <th className="px-3 py-2 font-semibold">الحالة</th>
                <th className="px-3 py-2 font-semibold">تفاصيل</th>
              </tr>
            </thead>
            <tbody>
              {data.labs.map((lab) => (
                <LabRow
                  key={lab.id}
                  lab={lab}
                  expanded={expanded === lab.id}
                  onToggle={() => setExpanded((current) => (current === lab.id ? null : lab.id))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function LabRow({
  lab,
  expanded,
  onToggle,
}: {
  lab: PortalLabResult
  expanded: boolean
  onToggle: () => void
}) {
  return (
    <>
      <tr className="border-t border-slate-100 align-middle">
        <td className="px-3 py-2.5 font-semibold text-slate-900">{lab.name}</td>
        <td className="px-3 py-2.5 font-mono text-zinc-700" dir="ltr">{lab.result}</td>
        <td className="px-3 py-2.5 font-mono text-zinc-700" dir="ltr">{lab.unit}</td>
        <td className="px-3 py-2.5 text-zinc-700">{lab.referenceRange}</td>
        <td className="px-3 py-2.5 font-mono text-zinc-700" dir="ltr">{lab.date}</td>
        <td className="px-3 py-2.5">
          <span className={`rounded-xl px-2 py-0.5 text-[11px] font-semibold leading-4 ${labBadgeClass(lab.statusKey)}`}>
            {lab.status}
          </span>
        </td>
        <td className="px-3 py-2.5">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded-sm bg-blue-50 px-2 py-1 text-[11px] font-semibold text-slate-900"
          >
            تقرير
            <ChevronDown className={`h-3 w-3 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="border-t border-slate-100 bg-blue-50/40">
          <td colSpan={7} className="px-4 py-3 text-right text-xs leading-5 text-zinc-700">
            {lab.report}
            <span className="mt-1 block font-mono text-[10px] text-zinc-500" dir="ltr">{lab.id}</span>
          </td>
        </tr>
      )}
    </>
  )
}

export function AskDoctorPanel({ data, onAction, onSendMessage }: PanelProps) {
  const [subject, setSubject] = useState('')
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (draft.trim().length < 10) {
      setError('يرجى كتابة سؤال واضح من 10 أحرف على الأقل.')
      return
    }
    if (!onSendMessage) {
      setError('خدمة المراسلة غير متاحة حالياً.')
      return
    }
    setSending(true)
    setError('')
    try {
      await onSendMessage({ subject: subject.trim(), body: draft.trim() })
      setDraft('')
      setSubject('')
      onAction('تم إرسال رسالتك إلى العيادة.')
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'تعذر إرسال الرسالة.')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="overflow-hidden rounded-lg bg-white shadow-sm">
      <div className="flex items-center gap-2 bg-blue-50 px-4 py-3">
        <MessageCircle className="h-4 w-4 text-slate-900" aria-hidden="true" />
        <h3 className="text-base font-semibold leading-6 text-slate-900">اسأل طبيبك</h3>
      </div>
      <div className="space-y-4 p-4">
        <div className="flex items-start gap-2 rounded-lg bg-rose-200/40 px-3 py-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-800" aria-hidden="true" />
          <p className="text-right text-xs leading-5 text-red-800">
            هذه القناة ليست خدمة طارئة. إذا كنت تعاني من أعراض حادة، توجه إلى أقرب طوارئ أو اتصل برقم الإسعاف.
          </p>
        </div>

        <form onSubmit={submit} className="space-y-2" noValidate>
          <label htmlFor="portal-subject" className="block text-right text-xs font-medium text-slate-900">
            موضوع الرسالة (اختياري)
          </label>
          <input
            id="portal-subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            maxLength={120}
            placeholder="مثال: استفسار عن جرعة دواء"
            className="w-full rounded-lg bg-blue-50 px-3 py-2.5 text-right text-xs leading-5 text-slate-900 outline-none placeholder:text-zinc-500 focus:ring-1 focus:ring-sky-950"
          />
          <label htmlFor="portal-question" className="block text-right text-xs font-medium text-slate-900">
            سؤالك للطبيب المعالج
          </label>
          <textarea
            id="portal-question"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              setError('')
            }}
            rows={5}
            placeholder="اكتب سؤالك هنا..."
            className="w-full resize-y rounded-lg bg-blue-50 px-3 py-2.5 text-right text-xs leading-5 text-slate-900 outline-none placeholder:text-zinc-500 focus:ring-1 focus:ring-sky-950"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] leading-4 text-zinc-600">
              تُحفظ الرسالة في ملفك الطبي وتظهر هنا؛ لا تُستخدم هذه القناة للحالات الطارئة.
            </p>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1 rounded-sm bg-sky-950 px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sending ? 'جارٍ الإرسال...' : 'إرسال الرسالة'}
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {error && <p className="text-right text-xs font-medium text-rose-700" role="alert">{error}</p>}
        </form>

        <div>
          <h4 className="text-right text-xs font-semibold text-slate-900">الرسائل السابقة</h4>
          {data.messages.length === 0 ? (
            <div className={emptyStateClass}>
              <SearchX className="h-6 w-6 text-zinc-400" aria-hidden="true" />
              <p className="text-xs font-medium text-zinc-600">لا توجد رسائل مسجلة بعد.</p>
            </div>
          ) : (
            <ul className="mt-2 space-y-2">
              {data.messages.map((message) => (
                <li key={message.id} className="rounded-lg bg-slate-50 p-3 text-right">
                  <p className="text-xs font-semibold text-slate-900">{message.subject}</p>
                  <p className="mt-1 text-xs leading-5 text-zinc-700">{message.body}</p>
                  <p className="mt-1 text-[10px] font-semibold text-slate-500">
                    {message.sender} • {message.sentAt}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

export function AppointmentsPanel({ data }: PanelProps) {
  return (
    <section className="space-y-4">
      <div className="overflow-hidden rounded-lg bg-white shadow-sm">
        <div className="flex items-center gap-2 bg-blue-50 px-4 py-3">
          <CalendarDays className="h-4 w-4 text-slate-900" aria-hidden="true" />
          <h3 className="text-base font-semibold leading-6 text-slate-900">الموعد القادم</h3>
        </div>
        {data.appointment ? (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="text-right">
              <p className="text-sm font-bold leading-6 text-slate-900">{data.appointment.dateLabel}</p>
              <p className="mt-1 text-xs font-medium leading-4 text-emerald-700">العيادة: {data.appointment.clinicLabel}</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-sm bg-teal-200 px-2 py-1 text-xs font-semibold text-emerald-700">
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              موعد مجدول
            </span>
          </div>
        ) : (
          <div className={emptyStateClass}>
            <CalendarDays className="h-6 w-6 text-zinc-400" aria-hidden="true" />
            <p className="text-xs font-medium text-zinc-600">لا توجد مواعيد مجدولة حالياً.</p>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-lg bg-white shadow-sm">
        <div className="flex items-center gap-2 bg-blue-50 px-4 py-3">
          <Stethoscope className="h-4 w-4 text-slate-900" aria-hidden="true" />
          <h3 className="text-base font-semibold leading-6 text-slate-900">الزيارات السابقة</h3>
        </div>
        {data.patient.visits.length === 0 ? (
          <div className={emptyStateClass}>
            <SearchX className="h-6 w-6 text-zinc-400" aria-hidden="true" />
            <p className="text-xs font-medium text-zinc-600">لا توجد زيارات مسجلة في ملفك.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.patient.visits.map((visit) => (
              <li key={visit.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="text-right">
                  <p className="text-xs font-semibold text-slate-900">{visit.reason}</p>
                  <p className="mt-0.5 text-[11px] text-zinc-600">
                    {visit.physician} • {visit.clinic}
                  </p>
                </div>
                <div className="text-left">
                  <p className="font-mono text-[11px] text-zinc-700" dir="ltr">{visit.date}</p>
                  <p className="mt-0.5 text-[10px] font-semibold text-emerald-700">{visit.status}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export function BillingPanel({ data }: PanelProps) {
  return (
    <section className="overflow-hidden rounded-lg bg-white shadow-sm">
      <div className="flex items-center gap-2 bg-blue-50 px-4 py-3">
        <FileText className="h-4 w-4 text-slate-900" aria-hidden="true" />
        <h3 className="text-base font-semibold leading-6 text-slate-900">الفواتير والتأمين</h3>
      </div>
      <div className={emptyStateClass}>
        <SearchX className="h-6 w-6 text-zinc-400" aria-hidden="true" />
        <p className="text-xs font-medium text-zinc-600">
          {data.billingMessage}
        </p>
      </div>
    </section>
  )
}
