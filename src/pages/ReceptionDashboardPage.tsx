import { useState } from 'react'
import type { Navigate } from '../appRoutes'
import type { Announce } from '../components/doctor/DashboardChrome'
import { AppShell } from '../components/layout/AppShell'
import { ReceptionAppointments } from '../components/reception/ReceptionAppointments'
import {
  ClinicStatusStrip,
  ReceptionActions,
  ReceptionStats,
} from '../components/reception/ReceptionOverview'
import { ReceptionPolicyCards } from '../components/reception/ReceptionPolicyCards'

type ReceptionDashboardPageProps = {
  navigate?: Navigate
}

export function ReceptionDashboardPage({ navigate }: ReceptionDashboardPageProps) {
  const [announcement, setAnnouncement] = useState('')
  const [query, setQuery] = useState('')
  const announce: Announce = (message) => setAnnouncement(message)
  const go: Navigate = (route) => navigate?.(route)

  return (
    <AppShell
      active="reception"
      navigate={go}
      onAction={announce}
      breadcrumb="لوحة تحكم الاستقبال"
      contentClassName="bg-slate-50"
      topSearchValue={query}
      onTopSearchChange={setQuery}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        <ReceptionActions
          onAction={announce}
          navigate={go}
          query={query}
          onQueryChange={setQuery}
        />
        <ReceptionStats />
        <ClinicStatusStrip onAction={announce} />
        <ReceptionAppointments query={query} onAction={announce} />
        <ReceptionPolicyCards />
      </div>

      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </AppShell>
  )
}
