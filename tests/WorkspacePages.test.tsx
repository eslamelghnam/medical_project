import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Navigate } from '../src/appRoutes'
import type { Me } from '../src/auth/types'
import { ApiError } from '../src/lib/authApi'
import { clinicApi } from '../src/lib/clinicApi'
import { clinicalApi } from '../src/lib/clinicalApi'
import { tenantToday } from '../src/lib/dateTime'
import { DoctorWorkspacePage } from '../src/pages/DoctorWorkspacePage'
import { ReceptionWorkspacePage } from '../src/pages/ReceptionWorkspacePage'
import { activeEncounter, appointment, branches, meWith, patient, settings } from './fixtures'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({ useAuth: () => ({ me: state.me }) }))

vi.mock('../src/lib/clinicalApi', () => ({
  clinicalApi: {
    listAppointments: vi.fn(),
    listPatients: vi.fn(),
    createAppointment: vi.fn(),
    changeAppointmentStatus: vi.fn(),
    checkInAppointment: vi.fn(),
    createEncounter: vi.fn(),
  },
}))

vi.mock('../src/lib/clinicApi', () => ({
  clinicApi: { getSettings: vi.fn(), listBranches: vi.fn(), listDoctors: vi.fn() },
}))

const api = vi.mocked(clinicalApi)
const allPermissions = [
  'tenant.patients.read',
  'tenant.patients.create',
  'tenant.appointments.read',
  'tenant.appointments.create',
  'tenant.appointments.update',
  'tenant.queue.manage',
  'tenant.encounters.create',
]

function setupList(empty = false) {
  api.listAppointments.mockResolvedValue({
    items: empty ? [] : [appointment],
    total: empty ? 0 : 1,
    page: 1,
    pageSize: 50,
  })
  api.listPatients.mockResolvedValue({ items: [patient], total: 1, page: 1, pageSize: 100 })
  vi.mocked(clinicApi.listDoctors).mockResolvedValue({ items: [], total: 0 })
}

describe('ReceptionWorkspacePage (M-9)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupList()
    api.checkInAppointment.mockResolvedValue({ ...appointment, queueNumber: 7 })
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    state.me = meWith(allPermissions)
  })

  it('wires the real appointment list to the tenant calendar date and RTL shell', async () => {
    const navigate: Navigate = vi.fn()
    render(<ReceptionWorkspacePage navigate={navigate} />)

    expect(await screen.findByText('مريض اختبار')).toBeTruthy()
    expect(api.listAppointments).toHaveBeenCalledWith(
      expect.objectContaining({ date: tenantToday(settings.profile.timezone), pageSize: 50 }),
    )
    expect(screen.getByRole('main')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('button', { name: 'تسجيل الوصول' })).toBeTruthy()
  })

  it('shows loading, then an empty state without privileged actions', async () => {
    api.listAppointments.mockImplementationOnce(() => new Promise<never>(() => {}))
    state.me = meWith([])
    const view = render(<ReceptionWorkspacePage />)
    expect(screen.getByText('جارٍ تحميل المواعيد...')).toBeTruthy()
    view.unmount()

    api.listAppointments.mockReset()
    setupList(true)
    render(<ReceptionWorkspacePage />)
    expect(await screen.findByText('لا توجد مواعيد لهذا اليوم.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'موعد جديد' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'تسجيل الوصول' })).toBeNull()
  })

  it('shows server errors and malformed list responses without patient data', async () => {
    api.listAppointments.mockReset()
    api.listAppointments.mockRejectedValue(
      new ApiError({ status: 403, code: 'FORBIDDEN', message: 'لا تملك صلاحية قراءة المواعيد.' }),
    )
    render(<ReceptionWorkspacePage />)
    expect(await screen.findByText('لا تملك صلاحية قراءة المواعيد.')).toBeTruthy()
    expect(screen.queryByText('مريض اختبار')).toBeNull()

    api.listAppointments.mockReset()
    api.listAppointments.mockResolvedValue({ items: 'not-an-array', total: 0 } as never)
    render(<ReceptionWorkspacePage />)
    expect(await screen.findByText('استجابة غير صالحة من الخادم. يُرجى المحاولة لاحقاً.')).toBeTruthy()
  })

  it('validates the booking form and only calls the API with valid input', async () => {
    render(<ReceptionWorkspacePage />)
    await screen.findByText('مريض اختبار')
    fireEvent.click(screen.getByRole('button', { name: 'موعد جديد' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'حجز' }))
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0)
    expect(api.createAppointment).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText(/المريض/), { target: { value: patient.id } })
    fireEvent.change(within(dialog).getByLabelText(/الوقت \(توقيت العيادة\)/), { target: { value: '2026-02-14T09:00' } })
    fireEvent.change(within(dialog).getByLabelText(/المدة بالدقائق/), { target: { value: '30' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'حجز' }))
    await waitFor(() => {
      expect(api.createAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: patient.id, startAt: '2026-02-14T09:00', durationMinutes: 30 }),
      )
    })
  })

  it('checks in a patient and navigates to the real patient file', async () => {
    const navigate: Navigate = vi.fn()
    render(<ReceptionWorkspacePage navigate={navigate} />)
    await screen.findByText('مريض اختبار')
    fireEvent.click(screen.getAllByRole('button', { name: 'الملف' })[0]!)
    expect(navigate).toHaveBeenCalledWith('record', { patient: patient.id, patientName: patient.fullName })

    fireEvent.click(screen.getByRole('button', { name: 'تسجيل الوصول' }))
    await waitFor(() => {
      expect(api.checkInAppointment).toHaveBeenCalledWith(appointment.id, 'Check-in from queue')
    })
  })
})

describe('DoctorWorkspacePage (M-9)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupList()
    api.createEncounter.mockResolvedValue(activeEncounter)
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    state.me = meWith(allPermissions)
  })

  it('shows doctor queue actions and starts an encounter with an explicit target', async () => {
    const navigate: Navigate = vi.fn()
    render(<DoctorWorkspacePage navigate={navigate} />)
    expect(await screen.findByText('مريض اختبار')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'استدعاء' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'تسجيل الوصول' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'بدء زيارة' }))
    await waitFor(() => {
      expect(api.createEncounter).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: patient.id, appointmentId: appointment.id }),
      )
      expect(navigate).toHaveBeenCalledWith('record', {
        patient: patient.id,
        patientName: patient.fullName,
        encounter: activeEncounter.id,
      })
    })
  })

  it('hides mutating actions and surfaces API errors for unauthorized users', async () => {
    state.me = meWith([])
    api.listAppointments.mockReset()
    api.listAppointments.mockRejectedValue(
      new ApiError({ status: 403, code: 'FORBIDDEN', message: 'صلاحية الطبيب غير متاحة.' }),
    )
    render(<DoctorWorkspacePage />)
    expect(await screen.findByText('صلاحية الطبيب غير متاحة.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'بدء زيارة' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'موعد جديد' })).toBeNull()
  })
})
