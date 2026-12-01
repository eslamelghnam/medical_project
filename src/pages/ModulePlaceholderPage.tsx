import { useState } from 'react'
import type { AppRoute, Navigate } from '../appRoutes'
import type { Announce } from '../components/doctor/DashboardChrome'
import { AppShell } from '../components/layout/AppShell'

type ModulePlaceholderPageProps = {
  active: AppRoute
  title: string
  description: string
  breadcrumb: string
  navigate?: Navigate
  contextLabel?: string
  contextName?: string
}

const highlights = [
  { label: 'السجلات المتاحة', value: '12', note: 'بيانات تجريبية للعرض' },
  { label: 'آخر تحديث', value: '09:30 ص', note: 'اليوم، الخميس 24 أكتوبر 2024' },
  { label: 'حالة الوحدة', value: 'قيد التفعيل', note: 'لا يوجد رابط خلفي متصل' },
]

export function ModulePlaceholderPage({
  active,
  title,
  description,
  breadcrumb,
  navigate,
  contextLabel,
  contextName,
}: ModulePlaceholderPageProps) {
  const [announcement, setAnnouncement] = useState('')
  const announce: Announce = (message) => setAnnouncement(message)

  return (
    <AppShell
      active={active}
      navigate={(route) => navigate?.(route)}
      onAction={announce}
      breadcrumb={breadcrumb}
      contentClassName="bg-slate-50"
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        {contextName ? (
          <div className="rounded-sm bg-emerald-700/10 px-3 py-2 text-right text-[11px] font-semibold leading-4 text-emerald-800">
            {contextLabel ? `${contextLabel} — ` : 'سياق المريض: '}
            {contextName}
          </div>
        ) : null}
        <section className="rounded-lg bg-white p-4 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)] sm:p-6">
          <h1 className="text-right text-2xl font-semibold leading-8 text-slate-900">{title}</h1>
          <p className="mt-1 text-right text-xs font-normal leading-5 text-zinc-700">{description}</p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {highlights.map((item) => (
              <article key={item.label} className="rounded-lg bg-blue-50 p-3">
                <p className="text-right text-[10px] font-semibold leading-4 text-zinc-500">{item.label}</p>
                <p className="text-right text-xl font-bold leading-7 text-slate-900">{item.value}</p>
                <p className="text-right text-[10px] font-semibold leading-4 text-zinc-700">{item.note}</p>
              </article>
            ))}
          </div>
          <button
            type="button"
            onClick={() => announce('سيتم تفعيل هذه الوحدة لاحقًا.')}
            className="mt-4 inline-flex items-center gap-1 rounded-lg bg-sky-950 px-4 py-1 text-xs font-semibold leading-4 text-white"
          >
            تفعيل الوحدة لاحقًا
          </button>
        </section>
      </div>

      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </AppShell>
  )
}
