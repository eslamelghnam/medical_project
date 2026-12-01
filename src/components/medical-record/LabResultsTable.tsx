import { FileText } from 'lucide-react'
import type { PatientLab } from '../../data/patients'

function resultClass(status: PatientLab['status']) {
  if (status === 'طبيعي') return 'bg-emerald-50 text-emerald-700'
  if (status === 'غير طبيعي') return 'bg-rose-50 text-red-700'
  return 'bg-blue-50 text-zinc-700'
}

export function LabResultsTable({
  labs,
  onViewReport,
}: {
  labs: PatientLab[]
  onViewReport: (lab: PatientLab) => void
}) {
  return (
    <section className="flex w-full flex-col overflow-hidden rounded-lg bg-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <h2 className="text-base font-semibold leading-6 text-slate-900">التحاليل والفحوصات المخبرية</h2>
        <p className="text-[10px] font-semibold leading-4 text-zinc-500">النتائج المسجلة خلال آخر 12 شهراً</p>
      </div>
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-right">
          <thead className="bg-blue-50 text-xs font-semibold leading-4 text-zinc-700">
            <tr>
              <th scope="col" className="px-3 py-3">اسم الفحص</th>
              <th scope="col" className="px-3 py-3">تاريخ الفحص</th>
              <th scope="col" className="px-3 py-3">النتيجة</th>
              <th scope="col" className="px-3 py-3">حالة النتيجة</th>
              <th scope="col" className="px-3 py-3">التقرير</th>
            </tr>
          </thead>
          <tbody>
            {labs.map((lab) => (
              <tr key={`${lab.name}-${lab.date}`} className="border-t border-blue-50 hover:bg-blue-50/40">
                <td className="px-3 py-3 text-xs font-semibold leading-4 text-slate-900">{lab.name}</td>
                <td className="px-3 py-3 text-xs font-medium leading-4 text-zinc-700">{lab.date}</td>
                <td className="px-3 py-3 font-mono text-xs font-medium leading-4 text-zinc-700">{lab.result}</td>
                <td className="px-3 py-3">
                  <span className={`rounded-xs px-1 py-0.5 text-[10px] font-semibold leading-4 ${resultClass(lab.status)}`}>
                    {lab.status}
                  </span>
                </td>
                <td className="px-3 py-3">
                  <button
                    type="button"
                    onClick={() => onViewReport(lab)}
                    className="inline-flex items-center gap-1 rounded-xs bg-blue-50 px-2 py-1 text-[10px] font-semibold leading-4 text-slate-900"
                  >
                    عرض النتيجة
                    <FileText className="h-3 w-3" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {labs.length === 0 ? (
          <p className="p-6 text-center text-xs font-medium leading-4 text-zinc-500">لا توجد تحاليل مسجلة.</p>
        ) : null}
      </div>
    </section>
  )
}
