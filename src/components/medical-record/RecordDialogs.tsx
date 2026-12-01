import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Patient, PatientLab, PatientVisit } from '../../data/patients'

export function ModalFrame({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className={`max-h-[88vh] w-full overflow-y-auto rounded-lg bg-white shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-xl'}`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-blue-50 bg-white px-4 py-3">
          <h2 className="text-base font-semibold leading-6 text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-sm p-1 text-zinc-500 hover:bg-blue-50 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  )
}

const fieldClass =
  'w-full rounded-sm bg-blue-50 px-2 py-1.5 text-right text-xs font-medium leading-4 text-slate-900 outline-none focus:ring-1 focus:ring-sky-950'
const labelClass = 'flex flex-col gap-1 text-right'

export function PatientEditDialog({
  patient,
  onClose,
  onSave,
}: {
  patient: Patient
  onClose: () => void
  onSave: (patient: Patient) => void
}) {
  const [form, setForm] = useState({
    name: patient.name,
    phone: patient.phone,
    email: patient.email,
    address: patient.address,
    bloodType: patient.bloodType,
    physician: patient.physician,
    nationalId: patient.nationalId,
  })

  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }))

  return (
    <ModalFrame title="تعديل بيانات المريض" onClose={onClose}>
      <form
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          onSave({
            ...patient,
            ...form,
            displayName: form.name,
            avatar: form.name.trim().charAt(0) || patient.avatar,
          })
        }}
      >
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">اسم المريض</span>
          <input className={fieldClass} value={form.name} onChange={(event) => update('name', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">رقم الهاتف</span>
          <input dir="ltr" className={fieldClass} value={form.phone} onChange={(event) => update('phone', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">البريد الإلكتروني</span>
          <input dir="ltr" className={fieldClass} value={form.email} onChange={(event) => update('email', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">فصيلة الدم</span>
          <input dir="ltr" className={fieldClass} value={form.bloodType} onChange={(event) => update('bloodType', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">رقم الهوية</span>
          <input dir="ltr" className={fieldClass} value={form.nationalId} onChange={(event) => update('nationalId', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">الطبيب المعالج</span>
          <input className={fieldClass} value={form.physician} onChange={(event) => update('physician', event.target.value)} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">العنوان الوطني</span>
          <input className={fieldClass} value={form.address} onChange={(event) => update('address', event.target.value)} />
        </label>
        <div className="flex items-center justify-end gap-2 sm:col-span-2">
          <button type="button" onClick={onClose} className="rounded-sm bg-blue-50 px-3 py-1.5 text-xs font-semibold leading-4 text-zinc-700">
            إلغاء
          </button>
          <button type="submit" className="rounded-sm bg-sky-950 px-3 py-1.5 text-xs font-semibold leading-4 text-white">
            حفظ التعديلات
          </button>
        </div>
      </form>
    </ModalFrame>
  )
}

export function AddVisitDialog({
  patient,
  onClose,
  onSubmit,
}: {
  patient: Patient
  onClose: () => void
  onSubmit: (visit: PatientVisit) => void
}) {
  const [form, setForm] = useState({
    date: '24 أكتوبر 2024',
    physician: patient.physician,
    specialty: 'باطنة وقلب',
    clinic: 'عيادة الباطنة التخصصية',
    reason: '',
    diagnosis: '',
    status: 'في الانتظار' as PatientVisit['status'],
  })

  const update = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }))

  return (
    <ModalFrame title={`زيارة جديدة — ${patient.name}`} onClose={onClose}>
      <form
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit({
            id: `#VIS-${Date.now().toString().slice(-4)}`,
            date: form.date || '24 أكتوبر 2024',
            physician: form.physician || patient.physician,
            specialty: form.specialty,
            clinic: form.clinic,
            reason: form.reason || 'كشف جديد',
            diagnosis: form.diagnosis || 'تحت التقييم',
            status: form.status,
            complaint: form.reason || 'كشف جديد',
            symptoms: 'لم يتم تسجيل الأعراض بعد.',
            vitals: {
              bloodPressure: '—',
              heartRate: '—',
              temperature: '—',
              weight: '—',
              height: '—',
            },
            treatment: 'خطة العلاج قيد التحديد.',
            notes: 'زيارة أضيفت حديثاً من واجهة السجل الطبي.',
          })
        }}
      >
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">تاريخ الزيارة</span>
          <input className={fieldClass} value={form.date} onChange={(event) => update('date', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">الطبيب المعالج</span>
          <input className={fieldClass} value={form.physician} onChange={(event) => update('physician', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">التخصص</span>
          <input className={fieldClass} value={form.specialty} onChange={(event) => update('specialty', event.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">العيادة</span>
          <input className={fieldClass} value={form.clinic} onChange={(event) => update('clinic', event.target.value)} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">سبب الزيارة</span>
          <input className={fieldClass} value={form.reason} onChange={(event) => update('reason', event.target.value)} placeholder="مثال: مراجعة ضغط الدم" />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">التشخيص الأولي</span>
          <input className={fieldClass} value={form.diagnosis} onChange={(event) => update('diagnosis', event.target.value)} placeholder="مثال: ارتفاع ضغط الدم" />
        </label>
        <label className={labelClass}>
          <span className="text-xs font-semibold leading-4 text-zinc-700">حالة الزيارة</span>
          <select
            className={fieldClass}
            value={form.status}
            onChange={(event) => update('status', event.target.value as PatientVisit['status'])}
          >
            <option value="في الانتظار">في الانتظار</option>
            <option value="مكتمل">مكتمل</option>
            <option value="ملغي">ملغي</option>
          </select>
        </label>
        <div className="flex items-end justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-sm bg-blue-50 px-3 py-1.5 text-xs font-semibold leading-4 text-zinc-700">
            إلغاء
          </button>
          <button type="submit" className="rounded-sm bg-sky-950 px-3 py-1.5 text-xs font-semibold leading-4 text-white">
            إضافة الزيارة
          </button>
        </div>
      </form>
    </ModalFrame>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-sm bg-blue-50 p-2">
      <p className="text-right text-[10px] font-semibold leading-4 text-zinc-500">{label}</p>
      <p className="mt-0.5 text-right text-xs font-medium leading-4 text-slate-900">{value}</p>
    </div>
  )
}

export function VisitDetailDialog({ visit, onClose }: { visit: PatientVisit; onClose: () => void }) {
  return (
    <ModalFrame title={`تفاصيل الزيارة ${visit.id}`} onClose={onClose} wide>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <DetailRow label="تاريخ الزيارة" value={visit.date} />
          <DetailRow label="الطبيب المعالج" value={visit.physician} />
          <DetailRow label="التخصص" value={visit.specialty} />
          <DetailRow label="حالة الزيارة" value={visit.status} />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <DetailRow label="العيادة" value={visit.clinic} />
          <DetailRow label="سبب الزيارة" value={visit.reason} />
        </div>
        <DetailRow label="الشكوى الرئيسية" value={visit.complaint} />
        <DetailRow label="الأعراض" value={visit.symptoms} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <DetailRow label="ضغط الدم" value={visit.vitals.bloodPressure} />
          <DetailRow label="النبض" value={visit.vitals.heartRate} />
          <DetailRow label="الحرارة" value={visit.vitals.temperature} />
          <DetailRow label="الوزن" value={visit.vitals.weight} />
          <DetailRow label="الطول" value={visit.vitals.height} />
        </div>
        <DetailRow label="التشخيص" value={visit.diagnosis} />
        <DetailRow label="خطة العلاج" value={visit.treatment} />
        <DetailRow label="ملاحظات الطبيب" value={visit.notes} />
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="rounded-sm bg-sky-950 px-3 py-1.5 text-xs font-semibold leading-4 text-white">
            إغلاق
          </button>
        </div>
      </div>
    </ModalFrame>
  )
}

export function LabReportDialog({ lab, onClose }: { lab: PatientLab; onClose: () => void }) {
  return (
    <ModalFrame title={`نتيجة ${lab.name}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <DetailRow label="تاريخ الفحص" value={lab.date} />
          <DetailRow label="النتيجة" value={lab.result} />
          <DetailRow label="الحالة" value={lab.status} />
        </div>
        <div className="rounded-sm border border-blue-100 p-3">
          <h3 className="text-right text-xs font-semibold leading-4 text-zinc-700">تقرير المختبر</h3>
          <p className="mt-1 text-right text-xs font-normal leading-5 text-zinc-700">{lab.report}</p>
        </div>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="rounded-sm bg-sky-950 px-3 py-1.5 text-xs font-semibold leading-4 text-white">
            إغلاق
          </button>
        </div>
      </div>
    </ModalFrame>
  )
}
