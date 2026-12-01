import { useState } from 'react'
import type { Navigate } from '../appRoutes'
import { useAuth } from '../auth/useAuth'
import { AppointmentsWorkspace } from '../components/clinical/AppointmentsWorkspace'
import { AppShell } from '../components/layout/AppShell'

export function ReceptionWorkspacePage({ navigate }: { navigate?: Navigate }) {
  const { me } = useAuth()
  const [announcement, setAnnouncement] = useState('')
  const go: Navigate = (route, params) => navigate?.(route, params)

  return (
    <AppShell
      active="reception"
      navigate={go}
      onAction={setAnnouncement}
      breadcrumb="لوحة تحكم الاستقبال"
      contentClassName="bg-slate-50"
      userFullName={me?.user.fullName}
      userRole={me?.memberships[0]?.roleName}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-5 sm:px-6 lg:px-8 2xl:px-10">
        <div>
          <h1 className="text-xl font-bold text-slate-900">الاستقبال والمواعيد</h1>
          <p className="mt-1 text-xs text-slate-500">تسجيل الوصول وحجز المواعيد من بيانات العيادة الفعلية.</p>
        </div>
        <AppointmentsWorkspace mode="reception" navigate={go} onAction={setAnnouncement} />
      </div>
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
    </AppShell>
  )
}
