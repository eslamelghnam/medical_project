import { MoreVertical, Search } from 'lucide-react'
import type { Patient } from '../../data/patients'
import type { Announce } from '../doctor/DashboardChrome'

export type PatientFilter = 'all' | 'month' | 'today'

const filters: Array<{ id: PatientFilter; label: string }> = [
  { id: 'month', label: 'مسجلون هذا الشهر' },
  { id: 'today', label: 'لديهم مواعيد اليوم' },
  { id: 'all', label: 'الكل' },
]

function matchesFilter(patient: Patient, filter: PatientFilter) {
  if (filter === 'all') return true
  if (filter === 'today') return patient.appointmentTone !== 'muted'
  return patient.registrationDate.includes('2024')
}

function appointmentClass(tone: Patient['appointmentTone']) {
  if (tone === 'emerald') return 'text-emerald-700'
  if (tone === 'sky') return 'text-blue-400'
  return 'text-zinc-500'
}

function badgeClass(tone: Patient['appointmentTone']) {
  if (tone === 'emerald') return 'bg-teal-200/30 text-emerald-700'
  return 'bg-sky-100 text-zinc-700'
}

function statusLabel(patient: Patient) {
  if (patient.mrn === 'MRN-9201') return 'ملف نشط'
  if (patient.mrn === 'MRN-8452') return 'مكتمل البيانات'
  if (patient.mrn === 'MRN-6923') return 'ملف نشط'
  return null
}

export function PatientsTable({
  patients,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  onBook,
  onView,
  onAction,
}: {
  patients: Patient[]
  query: string
  onQueryChange: (value: string) => void
  filter: PatientFilter
  onFilterChange: (value: PatientFilter) => void
  onBook: (patient: Patient) => void
  onView: (patient: Patient) => void
  onAction: Announce
}) {
  const normalizedQuery = query.trim()
  const visiblePatients = patients.filter((patient) => {
    if (!matchesFilter(patient, filter)) return false
    if (!normalizedQuery) return true
    return [patient.name, patient.mrn, patient.phone, patient.physician]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery.toLowerCase())
  })

  return (
    <section className="flex w-full flex-col overflow-hidden rounded-lg bg-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex w-full flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap items-center gap-1 overflow-hidden">
          <button
            type="button"
            aria-label="خيارات إضافية"
            onClick={() => onAction('تم فتح خيارات Flying البحث.')}
            className="rounded-sm px-1 pt-1 pb-2.5"
          >
            <MoreVertical className="h-3 w-3 text-zinc-500" aria-hidden="true" />
          </button>
          {filters.map((item) => {
            const active = filter === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onFilterChange(item.id)}
                className={`rounded-sm px-2 py-1 text-xs font-semibold leading-4 ${
                  active ? 'bg-sky-950 text-white' : 'bg-blue-50 text-zinc-700'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        <label className="flex min-w-[240px] flex-1 items-center gap-0 rounded-lg bg-blue-50 px-3 py-1">
          <span className="flex-1 text-right">
            <input
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="ابحث بالاسم، رقم الهاتف، أو رقم الملف الطبي (MRN)..."
              aria-label="ابحث بالاسم، رقم الهاتف، أو رقم الملف الطبي"
              className="w-full bg-transparent text-right text-xs font-normal leading-4 text-slate-900 outline-none placeholder:text-zinc-500"
            />
          </span>
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
        </label>
      </div>

      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-right">
          <thead className="bg-blue-50">
            <tr>
              <th scope="col" className="w-28 px-3 py-4 text-xs font-semibold leading-4 text-zinc-700">
                إجراءات سريعة
              </th>
              <th scope="col" className="w-28 px-3 py-4 text-right text-xs font-semibold leading-4 text-zinc-700">
                الموعد القادم / الحالة
              </th>
              <th scope="col" className="w-24 px-3 py-4 text-right text-xs font-semibold leading-4 text-zinc-700">
                تاريخ التسجيل
              </th>
              <th scope="col" className="w-24 px-3 py-4 text-right text-xs font-semibold leading-4 text-zinc-700">
                رقم الهاتف
              </th>
              <th scope="col" className="w-20 px-3 py-2 text-right text-xs font-semibold leading-4 text-zinc-700">
                رقم الملف
                <br />
                (MRN)
              </th>
              <th scope="col" className="w-40 px-3 py-4 text-right text-xs font-semibold leading-4 text-slate-900">
                المريض
              </th>
            </tr>
          </thead>
          <tbody>
            {visiblePatients.map((patient) => {
              const label = statusLabel(patient)
              return (
                <tr key={patient.mrn} className="border-t border-blue-50 hover:bg-blue-50/40">
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`خيارات ${patient.name}`}
                        onClick={() => onAction(`تم فتح خيارات ${patient.name}`)}
                        className="rounded-xs px-0.5 pt-0.5 pb-1.5"
                      >
                        <MoreVertical className="h-3 w-[3px] text-zinc-500" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onBook(patient)}
                        className="rounded-xs bg-emerald-700 px-1 py-0.5 text-[10px] font-semibold leading-4 text-white"
                      >
                        حجز
                      </button>
                      <button
                        type="button"
                        onClick={() => onView(patient)}
                        className="rounded-xs bg-blue-50 px-2.5 py-0.5 text-center text-[10px] font-semibold leading-4 text-slate-900"
                      >
                        عرض
                        <br />
                        الملف
                      </button>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-col items-end gap-0.5">
                      <div className={`flex items-center gap-1 text-xs font-semibold leading-4 ${appointmentClass(patient.appointmentTone)}`}>
                        <span className="whitespace-pre-line text-right">{patient.nextAppointment}</span>
                        {patient.appointmentTone !== 'muted' ? (
                          <span
                            className={`h-1.5 w-1 rounded-xl ${patient.appointmentTone === 'emerald' ? 'bg-emerald-700' : 'bg-blue-400'}`}
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>
                      {label ? (
                        <span className={`rounded-xs px-1 py-0.5 text-[10px] font-semibold leading-4 ${badgeClass(patient.appointmentTone)}`}>
                          {label}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-5 text-right text-xs font-semibold leading-4 text-zinc-700">
                    <span className="whitespace-pre-line">{patient.tableRegistrationDate}</span>
                  </td>
                  <td className="px-3 py-7 text-right font-mono text-xs font-medium leading-4 text-zinc-700">
                    {patient.phone}
                  </td>
                  <td className="px-3 py-4">
                    <div className="flex h-9 w-8 flex-col items-end justify-center rounded-xs bg-blue-50 px-1 text-right font-mono text-xs font-bold leading-4 text-slate-900">
                      <span>MRN-</span>
                      <span>{patient.mrn.replace('MRN-', '')}</span>
                    </div>
                  </td>
                  <td className="pl-3 pr-1">
                    <div className="flex items-center justify-end gap-2">
                      <div className="flex flex-col items-end">
                        <span className="whitespace-pre-line text-right text-base font-semibold leading-5 text-slate-900">
                          {patient.displayName}
                        </span>
                        <span className="text-right text-[10px] font-semibold leading-4 text-zinc-500">
                          {patient.age} سنة • {patient.gender}
                        </span>
                      </div>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-semibold leading-6 ${patient.avatarClass}`}>
                        {patient.avatar}
                      </span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="flex w-full flex-wrap items-center justify-between gap-2 bg-blue-50 px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onAction('الصفحة التالية غير متاحة في هذا العرض التجريبي.')}
            className="rounded-xs bg-white px-2 py-0.5 text-[10px] font-semibold leading-4 text-slate-900"
          >
            التالي
          </button>
          <span className="px-1 text-[10px] font-semibold leading-4 text-slate-900">1</span>
          <button
            type="button"
            disabled
            className="cursor-not-allowed rounded-xs bg-white px-2 py-0.5 text-[10px] font-semibold leading-4 text-zinc-500 opacity-50"
          >
            السابق
          </button>
        </div>
        <p className="text-right text-[10px] font-semibold leading-4 text-zinc-700">
          عرض {visiblePatients.length} من أصل 1,420 مريض مسجل
        </p>
      </div>
    </section>
  )
}
