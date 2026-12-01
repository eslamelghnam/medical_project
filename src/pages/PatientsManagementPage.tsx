import { useState } from 'react'
import type { Navigate } from '../appRoutes'
import type { Announce } from '../components/doctor/DashboardChrome'
import { AppShell } from '../components/layout/AppShell'
import { DoctorsOnDuty } from '../components/patients/DoctorsOnDuty'
import { PatientsHeader } from '../components/patients/PatientsHeader'
import { PatientsStats } from '../components/patients/PatientsStats'
import { PatientsTable, type PatientFilter } from '../components/patients/PatientsTable'
import { QuickBooking } from '../components/patients/QuickBooking'
import { UpcomingAppointments } from '../components/patients/UpcomingAppointments'
import { patients, type Patient } from '../data/patients'

type PatientsManagementPageProps = {
  navigate?: Navigate
}

export function PatientsManagementPage({ navigate }: PatientsManagementPageProps) {
  const [announcement, setAnnouncement] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<PatientFilter>('all')
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)

  const announce: Announce = (message) => setAnnouncement(message)
  const go: Navigate = (route, params) => navigate?.(route, params)

  return (
    <AppShell
      active="patients"
      navigate={go}
      onAction={announce}
      breadcrumb="سجل المرضى والمواعيد"
      contentClassName="bg-slate-50"
      topSearchValue={query}
      onTopSearchChange={setQuery}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        <PatientsHeader onAction={announce} navigate={go} />
        <PatientsStats onAction={announce} />

        <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-4">
            <PatientsTable
              patients={patients}
              query={query}
              onQueryChange={setQuery}
              filter={filter}
              onFilterChange={setFilter}
              onBook={(patient) => {
                setSelectedPatient(patient)
                announce(`تم تحديد ${patient.name} لحجز موعد جديد.`)
              }}
              onView={(patient) => {
                announce(`تم فتح السجل الطبي للمريض ${patient.name}`)
                go('record', { patient: patient.mrn })
              }}
              onAction={announce}
            />
            <DoctorsOnDuty onAction={announce} />
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <QuickBooking
              patients={patients}
              selectedPatient={selectedPatient}
              onSelectPatient={setSelectedPatient}
              onAction={announce}
            />
            <UpcomingAppointments onAction={announce} />
          </div>
        </div>
      </div>

      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </AppShell>
  )
}
