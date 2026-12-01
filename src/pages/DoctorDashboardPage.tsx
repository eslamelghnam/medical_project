import { useEffect, useState } from 'react'
import {
  AppointmentsPanel,
  type AppointmentFilter,
  type AppointmentSort,
} from '../components/doctor/AppointmentsPanel'
import type { Announce } from '../components/doctor/DashboardChrome'
import { QueueOverview } from '../components/doctor/DashboardTop'
import {
  countByStatus,
  loadDoctorAppointments,
  nextWaitingAppointment,
  signedInDoctor,
  type Appointment,
  type AppointmentStatus,
} from '../components/doctor/appointmentsData'
import { AppShell } from '../components/layout/AppShell'
import type { Navigate } from '../appRoutes'

type DoctorDashboardPageProps = {
  navigate?: Navigate
}

type LoadState = {
  status: 'loading' | 'ready' | 'error'
  items: Appointment[]
  error?: string
}

export function DoctorDashboardPage({ navigate }: DoctorDashboardPageProps) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading', items: [] })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<AppointmentFilter>('all')
  const [sort, setSort] = useState<AppointmentSort>('priority')
  const [announcement, setAnnouncement] = useState('')

  const announce: Announce = (message) => setAnnouncement(message)
  const go: Navigate = (route, params) => navigate?.(route, params)

  useEffect(() => {
    let cancelled = false
    loadDoctorAppointments(signedInDoctor).then(
      (items) => {
        if (!cancelled) setLoad({ status: 'ready', items })
      },
      (error: Error) => {
        if (!cancelled) setLoad({ status: 'error', items: [], error: error.message })
      },
    )
    return () => {
      cancelled = true
    }
  }, [])

  const counts = countByStatus(load.items)
  const next = nextWaitingAppointment(load.items)
  const hasActiveExamination = load.items.some((item) => item.status === 'in_progress')

  const updateAppointment = (id: string, update: (item: Appointment) => Appointment) => {
    setLoad((previous) => ({
      ...previous,
      items: previous.items.map((item) => (item.id === id ? update(item) : item)),
    }))
  }

  const refresh = () => {
    setLoad({ status: 'loading', items: [] })
    loadDoctorAppointments(signedInDoctor).then(
      (items) => setLoad({ status: 'ready', items }),
      (error: Error) => setLoad({ status: 'error', items: [], error: error.message }),
    )
  }

  const callNext = () => {
    if (hasActiveExamination) {
      announce('يوجد مريض داخل غرفة الكشف بالفعل. أكمل الكشف أولاً لاستدعاء التالي.')
      return
    }
    if (!next) {
      announce('لا يوجد مرضى بانتظار الاستدعاء حالياً.')
      return
    }
    updateAppointment(next.id, (item) => ({
      ...item,
      status: 'in_progress' as AppointmentStatus,
      statusNote: undefined,
    }))
    setSelectedId(next.id)
    announce(`تم استدعاء ${next.patient} من الطابور ${next.queueCode} إلى غرفة الكشف.`)
  }

  const startExamination = (id: string) => {
    const target = load.items.find((item) => item.id === id)
    if (!target) return
    if (target.status === 'completed') {
      announce('لا يمكن بدء كشف لمريض تم الفحص والمغادرة بالفعل.')
      return
    }
    if (target.status === 'in_progress') {
      setSelectedId(id)
      announce(`جلسة الكشف جارية بالفعل مع ${target.patient}.`)
      return
    }
    updateAppointment(id, (item) => ({
      ...item,
      status: 'in_progress',
      statusNote: undefined,
    }))
    setSelectedId(id)
    announce(`تم بدء الكشف مع ${target.patient}.`)
  }

  const completeExamination = (id: string) => {
    const target = load.items.find((item) => item.id === id)
    if (!target) return
    if (target.status === 'completed') {
      announce('هذا الموعد مكتمل بالفعل.')
      return
    }
    updateAppointment(id, (item) => ({
      ...item,
      status: 'completed',
      statusNote: undefined,
    }))
    setSelectedId(id)
    announce(`اكتمل كشف ${target.patient} وتم تحديث قائمة الانتظار.`)
  }

  const openRecord = (appointment: Appointment, context: string) => {
    announce(`تم فتح السجل الطبي للمريض ${appointment.patient}.`)
    go('record', {
      patient: appointment.patientId,
      patientName: appointment.patient,
      appointment: appointment.id,
      appointmentCode: appointment.queueCode,
      context,
    })
  }

  const openModule = (route: 'labs' | 'prescriptions', appointment: Appointment) => {
    const isLab = route === 'labs'
    announce(
      isLab
        ? `تم فتح طلب فحص مخبري للمريض ${appointment.patient}.`
        : `تم فتح وصفة سريعة للمريض ${appointment.patient}.`,
    )
    go(route, {
      patient: appointment.patientId,
      patientName: appointment.patient,
      appointment: appointment.id,
      appointmentCode: appointment.queueCode,
      context: isLab ? 'lab-request' : 'quick-prescription',
    })
  }

  return (
    <AppShell
      active="dashboard"
      navigate={go}
      onAction={announce}
      breadcrumb="لوحة الطبيب والمواعيد"
      contentClassName="bg-slate-50"
      navVariant="doctor"
      topSearchValue={query}
      onTopSearchChange={setQuery}
    >
      <div className="flex w-full flex-col gap-4 px-4 py-5 sm:px-6 lg:px-8 2xl:px-10">
        <QueueOverview
          counts={counts}
          nextQueueCode={next?.queueCode}
          canCallNext={!hasActiveExamination && Boolean(next)}
          onCallNext={callNext}
          onRefresh={refresh}
        />

        <AppointmentsPanel
          appointments={load.items}
          counts={counts}
          loading={load.status === 'loading'}
          error={load.error}
          query={query}
          onQueryChange={setQuery}
          filter={filter}
          onFilterChange={setFilter}
          sort={sort}
          onSortChange={setSort}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onStart={startExamination}
          onComplete={completeExamination}
          onOpenRecord={openRecord}
          onOpenModule={openModule}
          onAction={announce}
        />
      </div>

      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      {announcement ? (
        <div className="fixed bottom-4 left-4 z-40 max-w-sm rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold leading-5 text-white shadow-lg">
          {announcement}
        </div>
      ) : null}
    </AppShell>
  )
}
