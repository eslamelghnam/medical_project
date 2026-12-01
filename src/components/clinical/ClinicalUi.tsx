import { useEffect, useRef, type ReactNode } from 'react'

export function LoadingState({ label = 'جارٍ تحميل البيانات...' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-10 text-sm text-slate-600">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-teal-600" aria-hidden="true" />
      {label}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-6 text-sm text-rose-800">
      <span className="font-semibold">تعذر تحميل البيانات</span>
      <span>{message}</span>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="w-fit rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white">
          إعادة المحاولة
        </button>
      ) : null}
    </div>
  )
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
      {message}
    </div>
  )
}

export function FormErrors({ errors }: { errors: Record<string, string[]> }) {
  const entries = Object.entries(errors)
  if (!entries.length) return null
  return (
    <ul role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
      {entries.flatMap(([field, messages]) =>
        messages.map((message) => (
          <li key={`${field}:${message}`}>
            <span className="font-semibold">{field}: </span>
            {message}
          </li>
        )),
      )}
    </ul>
  )
}

export function FormDialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    const previous = document.activeElement as HTMLElement | null
    dialog?.querySelector<HTMLElement>('button, input, select, textarea, [href]')?.focus()
    return () => previous?.focus()
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" dir="rtl" lang="ar">
      <form
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
        }}
        onSubmit={(event) => event.preventDefault()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        <div className="flex flex-col gap-3">{children}</div>
      </form>
    </div>
  )
}

/** Second, explicit step before signing, amending or cancelling a clinical record. */
export function ConfirmAction({
  prompt,
  confirmLabel = 'تأكيد التنفيذ',
  busy = false,
  onConfirm,
  onCancel,
}: {
  prompt: string
  confirmLabel?: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div role="alertdialog" aria-label="تأكيد العملية" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
      <p>{prompt}</p>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg border border-amber-300 px-3 py-2">رجوع</button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  )
}

export function Field({ label, children, error }: { label: string; children: ReactNode; error?: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
      {label}
      {children}
      {error ? (
        <span role="alert" className="text-[11px] font-medium text-rose-600">
          {error}
        </span>
      ) : null}
    </label>
  )
}

export function SectionCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-slate-800">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const palette: Record<string, string> = {
    scheduled: 'bg-sky-100 text-sky-800',
    waiting: 'bg-amber-100 text-amber-900',
    in_examination: 'bg-emerald-100 text-emerald-800',
    completed: 'bg-blue-50 text-slate-700',
    cancelled: 'bg-slate-200 text-slate-700',
    no_show: 'bg-rose-100 text-rose-800',
    draft: 'bg-slate-100 text-slate-700',
    signed: 'bg-emerald-100 text-emerald-800',
    active: 'bg-emerald-100 text-emerald-800',
    void: 'bg-rose-100 text-rose-800',
    ordered: 'bg-sky-100 text-sky-800',
    in_progress: 'bg-amber-100 text-amber-900',
  }
  return (
    <span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${palette[status] ?? 'bg-slate-100 text-slate-700'}`}>
      {status.replace(/_/g, ' ')}
    </span>
  )
}
