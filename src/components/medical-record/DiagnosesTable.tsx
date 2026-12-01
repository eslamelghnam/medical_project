import type { PatientDiagnosis } from '../../data/patients'

export function DiagnosesTable({ diagnoses }: { diagnoses: PatientDiagnosis[] }) {
  return (
    <section className="flex w-full flex-col overflow-hidden rounded-lg bg-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <h2 className="text-base font-semibold leading-6 text-slate-900">التشخيصات المسجلة (ICD-10)</h2>
        <p className="text-[10px] font-semibold leading-4 text-zinc-500">التشخيصات في الملف الطبي التجريبي</p>
      </div>
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-right">
          <thead className="bg-blue-50 text-xs font-semibold leading-4 text-zinc-700">
            <tr>
              <th scope="col" className="px-3 py-3">كود ICD-10</th>
              <th scope="col" className="px-3 py-3">اسم التشخيص</th>
              <th scope="col" className="px-3 py-3">تاريخ التشخيص</th>
              <th scope="col" className="px-3 py-3">الطبيب المعالج</th>
              <th scope="col" className="px-3 py-3">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {diagnoses.map((diagnosis) => (
              <tr key={`${diagnosis.code}-${diagnosis.diagnosedAt}`} className="border-t border-blue-50 hover:bg-blue-50/40">
                <td className="px-3 py-3 font-mono text-xs font-bold leading-4 text-sky-950">{diagnosis.code}</td>
                <td className="px-3 py-3 text-xs font-semibold leading-4 text-slate-900">{diagnosis.name}</td>
                <td className="px-3 py-3 text-xs font-medium leading-4 text-zinc-700">{diagnosis.diagnosedAt}</td>
                <td className="px-3 py-3 text-xs font-medium leading-4 text-zinc-700">{diagnosis.physician}</td>
                <td className="px-3 py-3">
                  <span className="rounded-xs bg-emerald-50 px-1 py-0.5 text-[10px] font-semibold leading-4 text-emerald-700">
                    {diagnosis.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {diagnoses.length === 0 ? (
          <p className="p-6 text-center text-xs font-medium leading-4 text-zinc-500">لا توجد تشخيصات مسجلة.</p>
        ) : null}
      </div>
    </section>
  )
}
