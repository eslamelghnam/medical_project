import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../src/auth/types'
import { clinicApi } from '../src/lib/clinicApi'
import { clinicalApi } from '../src/lib/clinicalApi'
import { PatientFilePage } from '../src/pages/PatientFilePage'
import { PatientsPage } from '../src/pages/PatientsPage'
import { branches, makeRecord, meWith, patient, settings } from './fixtures'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({ useAuth: () => ({ me: state.me }) }))

vi.mock('../src/lib/clinicalApi', () => ({
  clinicalApi: {
    listPatients: vi.fn(),
    createPatient: vi.fn(),
    getPatient: vi.fn(),
    getPatientRecord: vi.fn(),
    getPatientTimeline: vi.fn(),
    listAppointments: vi.fn(),
    createAppointment: vi.fn(),
    changeAppointmentStatus: vi.fn(),
    checkInAppointment: vi.fn(),
    createEncounter: vi.fn(),
    addNote: vi.fn(),
    addDiagnosis: vi.fn(),
    signEncounter: vi.fn(),
    createPrescription: vi.fn(),
    addPrescriptionItem: vi.fn(),
    signPrescription: vi.fn(),
    amendPrescription: vi.fn(),
    listPrescriptions: vi.fn(),
    listLabOrders: vi.fn(),
    changeLabOrderStatus: vi.fn(),
    createLabOrder: vi.fn(),
  },
}))

vi.mock('../src/lib/clinicApi', () => ({
  clinicApi: {
    getSettings: vi.fn(),
    listBranches: vi.fn(),
    listDoctors: vi.fn(),
  },
}))

const api = vi.mocked(clinicalApi)

describe('Phase 6 clinical UI wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listPatients.mockResolvedValue({ items: [patient], total: 1, page: 1, pageSize: 10 })
    api.createPatient.mockResolvedValue(patient)
    api.getPatient.mockResolvedValue(patient)
    api.getPatientRecord.mockResolvedValue(makeRecord())
    api.listAppointments.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 })
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    vi.mocked(clinicApi.listDoctors).mockResolvedValue({ items: [], total: 0 })
  })

  it('renders real API patients and hides registration without permission', async () => {
    state.me = meWith(['tenant.patients.read'])
    render(<PatientsPage />)

    expect(await screen.findByText('مريض اختبار')).toBeTruthy()
    expect(api.listPatients).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 10 }))
    expect(screen.queryByRole('button', { name: 'تسجيل مريض جديد' })).toBeNull()
  })

  it('validates the registration form with Zod before calling the API', async () => {
    state.me = meWith(['tenant.patients.read', 'tenant.patients.create'])
    render(<PatientsPage />)
    await screen.findByText('مريض اختبار')

    fireEvent.click(screen.getByRole('button', { name: 'تسجيل مريض جديد' }))
    const reason = screen.getByLabelText('سبب التسجيل')
    const name = screen.getByLabelText('الاسم الكامل')
    fireEvent.change(name, { target: { value: 'مريض جديد' } })
    fireEvent.change(reason, { target: { value: 'قصير' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }))

    expect((await screen.findAllByText(/سبب العملية مطلوب/)).length).toBeGreaterThan(0)
    expect(api.createPatient).not.toHaveBeenCalled()

    fireEvent.change(reason, { target: { value: 'تسجيل مريض جديد بواجهة حقيقية' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }))

    await waitFor(() => {
      expect(api.createPatient).toHaveBeenCalledWith(
        expect.objectContaining({ fullName: 'مريض جديد', reason: 'تسجيل مريض جديد بواجهة حقيقية' }),
      )
    })
  })

  it('renders timeline entries with the server kind/id/at/label fields', async () => {
    state.me = meWith(['tenant.patients.read', 'tenant.encounters.read'])
    render(<PatientFilePage patientMrn={patient.id} />)

    expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()
    expect(screen.getByText('examination')).toBeTruthy()
    expect(screen.getByText(/lab_order/)).toBeTruthy()
    expect(screen.getByText('77777777-7777-4777-8777-777777777777')).toBeTruthy()
    expect(screen.getByText('ordered')).toBeTruthy()
  })

  it('loads the medical file from the patient record endpoint and gates encounter signing', async () => {
    state.me = meWith(['tenant.patients.read', 'tenant.encounters.read', 'tenant.encounters.sign'])
    render(<PatientFilePage patientMrn={patient.id} />)

    expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()
    expect(api.getPatient).toHaveBeenCalledWith(patient.id)
    expect(api.getPatientRecord).toHaveBeenCalledWith(patient.id)
    expect(screen.getByRole('button', { name: 'توقيع الزيارة' })).toBeTruthy()
  })

  it('hides signing and prescription controls without clinical permissions', async () => {
    state.me = meWith(['tenant.patients.read', 'tenant.encounters.read'])
    render(<PatientFilePage patientMrn={patient.id} />)

    expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'توقيع الزيارة' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'وصفة جديدة' })).toBeNull()
  })

  it('shows an error state when the patient record request fails', async () => {
    state.me = meWith(['tenant.patients.read', 'tenant.encounters.read'])
    api.getPatientRecord.mockRejectedValueOnce(new Error('تعذر قراءة الملف الطبي'))
    render(<PatientFilePage patientMrn={patient.id} />)

    expect(await screen.findByText('تعذر قراءة الملف الطبي')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeTruthy()
  })
})
