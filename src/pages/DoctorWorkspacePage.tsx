import { useState } from 'react'
import type { Navigate } from '../appRoutes'
import { useAuth } from '../auth/useAuth'
import { AppointmentsWorkspace } from '../components/clinical/AppointmentsWorkspace'
import { DoctorExamPanel } from '../components/clinical/DoctorExamPanel'
import { AppShell } from '../components/layout/AppShell'

export function DoctorWorkspacePage({ navigate }: { navigate?: Navigate }) {
  const { me } = useAuth()
  const [announcement, setAnnouncement] = useState('')
  const go: Navigate = (route, params) => navigate?.(route, params)

  return (
    <AppShell
      active="dashboard"
      navigate={go}
      onAction={setAnnouncement}
      breadcrumb="لوحة الطبيب والمواعيد"
      contentClassName="bg-slate-50"
      navVariant="doctor"
      userFullName={me?.user.fullName}
      userRole={me?.memberships[0]?.roleName}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-5 sm:px-6 lg:px-8 2xl:px-10">
        <div>
          <h1 className="text-xl font-bold text-slate-900">مواعيد اليوم والطابور</h1>
          <p className="mt-1 text-xs text-slate-500">البيانات والمهام متاحة حسب صلاحياتك الصادرة من الخادم.</p>
        </div>
        <AppointmentsWorkspace mode="doctor" navigate={go} onAction={setAnnouncement} />
        <DoctorExamPanel onAction={setAnnouncement} />
      </div>
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
    </AppShell>
  )
}
