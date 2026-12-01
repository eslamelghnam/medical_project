import { useState } from 'react'
import type { Patient } from '../../data/patients'
import type { Announce } from '../doctor/DashboardChrome'

const times = ['10:00 ص', '10:30 ص', '11:00 ص', '11:30 ص', '12:00 م', '12:30 م']
const reasons = ['كشف جديد', 'مراجعة دورية', 'استشارة متابعة', 'تطعيم وقائي']

export function QuickBooking({
  patients,
  selectedPatient,
  onSelectPatient,
  onAction,
}: {
  patients: Patient[]
  selectedPatient: Patient | null
  onSelectPatient: (patient: Patient | null) => void
  onAction: Announce
}) {
  const [time, setTime] = useState('10:00 ص')
  const [reason, setReason] = useState('كشف جديد')

  return (
    <section className="flex w-full flex-col gap-2 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex items-center justify-between gap-2 border-b border-blue-50 pb-2">
        <div className="flex items-center gap-1">
          <span className="h-4 w-4 rounded-sm bg-emerald-700" aria-hidden="true" />
          <h2 className="text-base font-semibold leading-6 text-slate-900">حجز موعد سريع</h2>
        </div>
        <span className="text-[10px] font-semibold leading-4 text-zinc-500">خطوة واحدة</span>
      </div>

      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-0.5 text-right">
          <span className="text-xs font-semibold leading-4 text-zinc-700">المريض المحدد</span>
          <div className="relative">
            <input
              readOnly
              value={selectedPatient ? `${selectedPatient.name} — ${selectedPatient.mrn}` : ''}
              placeholder="ابحث أو انقر 'حجز' من الجدول..."
              aria-label="المريض المحدد"
              className="w-full rounded-sm bg-blue-50 px-3 py-1.5 pr-8 text-right text-xs font-normal leading-4 text-slate-900 outline-none placeholder:text-zinc-500"
            />
            <span className="absolute right-2 top-1.5 h-2.5 w-2.5 text-zinc-500" aria-hidden="true">
              ⌕
            </span>
          </div>
          <select
            aria-label="اختيار مريض من القائمة"
            value={selectedPatient?.mrn ?? ''}
            onChange={(event) =>
              onSelectPatient(patients.find((patient) => patient.mrn === event.target.value) ?? null)
            }
            className="sr-only"
          >
            <option value="">ابحث أو انقر 'حجز' من الجدول...</option>
            {patients.map((patient) => (
              <option key={patient.mrn} value={patient.mrn}>
                {patient.name} — {patient.mrn}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-0.5 text-right">
          <span className="text-xs font-semibold leading-4 text-zinc-700">الطبيب والعيادة</span>
          <select
            aria-label="الطبيب والعيادة"
            className="w-full rounded-sm bg-blue-50 px-4 py-1 text-right text-xs font-normal leading-4 text-slate-900 outline-none"
          >
            <option>د. أحمد المنصور — عيادة الباطنة التخصصية</option>
            <option>د. سارة الشهري — عيادة الجلدية والتجميل</option>
            <option>د. وليد الزهراني — عيادة طب الأطفال</option>
          </select>
        </label>

        <label className="flex flex-col gap-0.5 text-right">
          <span className="text-xs font-semibold leading-4 text-zinc-700">تاريخ الموعد</span>
          <input
            readOnly
            value="10 / 24 / 2024"
            aria-label="تاريخ الموعد"
            className="w-full rounded-sm bg-blue-50 px-3 py-1 text-right text-xs font-normal leading-4 text-slate-900 outline-none"
          />
        </label>

        <fieldset className="flex flex-col gap-0.5">
          <legend className="text-right text-xs font-semibold leading-4 text-zinc-700">الأوقات المتاحة</legend>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {times.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setTime(item)}
                className={`rounded-xs px-2 py-0.5 text-[10px] font-semibold leading-4 ${
                  time === item ? 'bg-sky-950 text-white' : 'bg-blue-50 text-slate-900'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-0.5">
          <legend className="text-right text-xs font-semibold leading-4 text-zinc-700">
            سبب الزيارة / نوع الحجز
          </legend>
          <div className="flex flex-col gap-1">
            {reasons.map((item) => (
              <label
                key={item}
                className="flex h-5 items-center justify-end gap-1 rounded-sm bg-blue-50 px-1 py-1"
              >
                <span className="text-right text-[10px] font-semibold leading-4 text-slate-900">{item}</span>
                <input
                  type="radio"
                  name="quick-booking-reason"
                  checked={reason === item}
                  onChange={() => setReason(item)}
                  className="h-3 w-3 accent-slate-900"
                />
              </label>
            ))}
          </div>
        </fieldset>

        <button
          type="button"
          onClick={() =>
            onAction(
              selectedPatient
                ? `تم تأكيد حجز ${selectedPatient.name} الساعة ${time} — ${reason}.`
                : 'يرجى اختيار المريض أولاً من الجدول.',
            )
          }
          className="mt-1 w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold leading-4 text-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
        >
          تأكيد وحجز الموعد
        </button>
      </div>
    </section>
  )
}
