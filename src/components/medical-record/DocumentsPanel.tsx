import { Download, FileText, Printer } from 'lucide-react'
import type { PatientDocument } from '../../data/patients'

export function DocumentsPanel({
  documents,
  onAction,
}: {
  documents: PatientDocument[]
  onAction: (message: string) => void
}) {
  return (
    <section className="flex w-full flex-col gap-2 rounded-lg bg-white p-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-50 pb-2">
        <div className="flex items-center gap-1">
          <span className="h-4 w-4 rounded-sm bg-sky-950" aria-hidden="true" />
          <h2 className="text-base font-semibold leading-6 text-slate-900">المستندات والتقارير</h2>
        </div>
        <p className="text-[10px] font-semibold leading-4 text-zinc-500">{documents.length} مستند في الملف</p>
      </div>

      {documents.length > 0 ? (
        <div className="grid w-full grid-cols-1 gap-2 md:grid-cols-2 2xl:grid-cols-3">
          {documents.map((document) => (
            <article key={document.name} className="flex items-center justify-between gap-2 rounded-sm border border-blue-100 p-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50">
                  <FileText className="h-4 w-4 text-sky-950" aria-hidden="true" />
                </span>
                <div className="min-w-0 text-right">
                  <p className="truncate text-xs font-semibold leading-4 text-slate-900">{document.name}</p>
                  <p className="text-[10px] font-medium leading-4 text-zinc-500">
                    {document.type} • {document.date} • {document.size}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onAction(`تم عرض ${document.name}`)}
                  className="rounded-xs bg-blue-50 px-2 py-1 text-[10px] font-semibold leading-4 text-slate-900"
                >
                  عرض
                </button>
                <button
                  type="button"
                  aria-label={`طباعة ${document.name}`}
                  onClick={() => onAction(`تمت طباعة ${document.name}`)}
                  className="rounded-xs bg-white p-1 text-zinc-700 hover:bg-blue-50"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`تنزيل ${document.name}`}
                  onClick={() => onAction(`تم تنزيل ${document.name}`)}
                  className="rounded-xs bg-white p-1 text-zinc-700 hover:bg-blue-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="p-6 text-center text-xs font-medium leading-4 text-zinc-500">
          لا توجد مستندات مرفقة بهذا الملف الطبي.
        </p>
      )}
    </section>
  )
}
