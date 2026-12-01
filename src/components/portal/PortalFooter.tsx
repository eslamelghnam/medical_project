import { ShieldCheck } from 'lucide-react'

type PortalFooterProps = {
  clinicName: string
  supportPhone: string
  onAction: (message: string) => void
}

export function PortalFooter({ clinicName, supportPhone, onAction }: PortalFooterProps) {
  return (
    <footer className="w-full bg-white shadow-[0px_-1px_4px_0px_rgba(15,43,72,0.03)]">
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-3 text-xs font-normal leading-4 text-zinc-700">
          <button
            type="button"
            onClick={() => onAction('سيتم فتح صفحة المساعدة والدعم الطبي.')}
            className="hover:text-slate-900 hover:underline"
          >
            المساعدة والدعم الطبي
          </button>
          <span className="text-neutral-300">•</span>
          <button
            type="button"
            onClick={() => onAction('سيتم فتح سياسة الخصوصية وسرية البيانات.')}
            className="hover:text-slate-900 hover:underline"
          >
            سياسة الخصوصية وسرية البيانات
          </button>
          <span className="text-neutral-300">•</span>
          <span className="font-mono font-medium" dir="ltr">
            {supportPhone || 'غير مسجل'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-right">
          <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          <p className="text-xs font-normal leading-4 text-zinc-700">
            {clinicName}
            <span className="block text-[10px] font-medium text-zinc-500">
              بيانات الاعتماد تُعرض إذا كانت مسجلة في إعدادات العيادة
            </span>
          </p>
        </div>
      </div>
    </footer>
  )
}
