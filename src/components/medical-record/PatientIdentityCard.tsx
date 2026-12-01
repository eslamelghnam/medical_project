import { CalendarDays, Droplet, Mail, MapPin, Phone, Stethoscope, UserRound } from 'lucide-react'
import type { Patient } from '../../data/patients'

function Detail({
  label,
  value,
  icon: Icon,
  wide = false,
  mono = false,
}: {
  label: string
  value: string
  icon?: typeof UserRound
  wide?: boolean
  mono?: boolean
}) {
  return (
    <div className={`rounded-sm bg-blue-50 p-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-right text-xs font-semibold leading-4 text-zinc-700">{label}</span>
        {Icon ? <Icon className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" /> : null}
      </div>
      <p
        dir={/[ا-ي]/.test(value) ? 'rtl' : 'ltr'}
        className={`mt-1 text-right text-xs font-medium leading-4 text-slate-900 ${mono ? 'font-mono' : ''}`}
      >
        {value}
      </p>
    </div>
  )
}

export function PatientIdentityCard({ patient }: { patient: Patient }) {
  return (
    <section className="flex w-full flex-col gap-3 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-50 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`flex h-12 w-12 items-center justify-center rounded-xl text-lg font-semibold leading-6 ${patient.avatarClass}`}>
            {patient.avatar}
          </span>
          <div className="text-right">
            <h2 className="text-xl font-semibold leading-7 text-slate-900">{patient.name}</h2>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
              <span className="rounded-xs bg-blue-50 px-1 py-0.5 font-mono text-[10px] font-semibold leading-4 text-slate-900">
                {patient.mrn}
              </span>
              <span className="rounded-xs bg-teal-200 px-1 py-0.5 text-[10px] font-semibold leading-4 text-emerald-700">
                {patient.status}
              </span>
              <span className="text-[10px] font-semibold leading-4 text-zinc-500">
                تاريخ التسجيل: {patient.registrationDate}
              </span>
            </div>
          </div>
        </div>
        <h3 className="text-base font-semibold leading-6 text-slate-900">بيانات المريض الأساسية</h3>
      </div>

      <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Detail label="العمر" value={`${patient.age} سنة`} icon={UserRound} />
        <Detail label="الجنس" value={patient.gender} />
        <Detail label="تاريخ الميلاد" value={patient.dateOfBirth} icon={CalendarDays} />
        <Detail label="فصيلة الدم" value={patient.bloodType} icon={Droplet} mono />
        <Detail label="رقم الهاتف" value={patient.phone} icon={Phone} mono />
        <Detail label="البريد الإلكتروني" value={patient.email} icon={Mail} />
        <Detail label="الجنسية" value={patient.nationality} />
        <Detail label="رقم الهوية الوطنية" value={patient.nationalId} mono />
        <Detail label="الطبيب المعالج" value={patient.physician} icon={Stethoscope} />
        <Detail label="العنوان الوطني" value={patient.address} icon={MapPin} wide />
      </div>
    </section>
  )
}
