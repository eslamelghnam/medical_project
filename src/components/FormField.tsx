import type { ReactNode } from 'react'

type FormFieldProps = {
  id: string
  label: string
  icon?: ReactNode
  action?: ReactNode
  error?: string
  children: ReactNode
}

export function FormField({ id, label, icon, action, error, children }: FormFieldProps) {
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="flex w-full items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="flex items-center gap-1 text-xs font-semibold leading-4 text-slate-900"
        >
          <span>{label}</span>
          {icon}
        </label>
        {action}
      </div>

      {children}

      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[11px] font-medium leading-4 text-rose-600">
          {error}
        </p>
      ) : null}
    </div>
  )
}
