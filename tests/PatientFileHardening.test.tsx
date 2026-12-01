import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../src/auth/types'
import { ApiError } from '../src/lib/authApi'
import { clinicApi } from '../src/lib/clinicApi'
import { clinicalApi } from '../src/lib/clinicalApi'
import { PatientFilePage } from '../src/pages/PatientFilePage'
import {
  activeEncounterId,
  branches,
  foreignEncounter,
  makeRecord,
  meWith,
  oldSignedEncounterId,
  otherPatient,
  otherPatientEncounterId,
  patient,
  settings,
} from './fixtures'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({ useAuth: () => ({ me: state.me }) }))

vi.mock('../src/lib/clinicalApi', () => ({
  clinicalApi: {
    getPatient: vi.fn(),
    listPatients: vi.fn(),
    getPatientRecord: vi.fn(),
    getPatientTimeline: vi.fn(),
    addNote: vi.fn(),
    addDiagnosis: vi.fn(),
    createPrescription: vi.fn(),
    signEncounter: vi.fn(),
    signPrescription: vi.fn(),
    listMedications: vi.fn(),
    checkContraindication: vi.fn(),
    listContraindicationChecks: vi.fn(),
    addPrescriptionItem: vi.fn(),
    amendPrescription: vi.fn(),
    createLabOrder: vi.fn(),
    changeLabOrderStatus: vi.fn(),
  },
}))

vi.mock('../src/lib/clinicApi', () => ({
  clinicApi: { getSettings: vi.fn(), listBranches: vi.fn() },
}))

const api = vi.mocked(clinicalApi)
const clinicalPermissions = [
  'tenant.patients.read',
  'tenant.encounters.read',
  'tenant.encounters.create',
  'tenant.diagnoses.manage',
  'tenant.prescriptions.create',
  'tenant.prescriptions.read',
  'tenant.labs.read',
]

async function waitForFile() {
  expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()
}

describe('patient file timeline contract (H-4)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.getPatient.mockResolvedValue(patient)
    api.getPatientRecord.mockResolvedValue(makeRecord())
    api.listMedications.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 200 } as never)
    api.listContraindicationChecks.mockResolvedValue({ items: [] } as never)
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    state.me = meWith(clinicalPermissions)
  })

  it('renders every backend timeline kind using kind/id/at/label', async () => {
    render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    await waitForFile()

    for (const label of ['scheduled', 'examination', 'J10', 'draft', 'ordered']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    expect(screen.getByText(/appointment/)).toBeTruthy()
    expect(screen.getByText(/lab_order/)).toBeTruthy()
    expect(screen.getByText('55555555-5555-4555-8555-555555555555')).toBeTruthy()
    expect(screen.getByText('77777777-7777-4777-8777-777777777777')).toBeTruthy()
    expect(screen.queryByText(/entityId|occurredAt/)).toBeNull()
  })

  it('shows an empty Arabic state when the backend timeline is empty', async () => {
    api.getPatientRecord.mockResolvedValueOnce(makeRecord({ timeline: [] }))
    render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    await waitForFile()

    expect(screen.getByText('لا توجد أحداث سريرية بعد.')).toBeTruthy()
  })

  it('shows an error for a malformed timeline response without rendering partial data', async () => {
    api.getPatientRecord.mockRejectedValueOnce(
      new ApiError({
        status: 502,
        code: 'INVALID_TIMELINE_RESPONSE',
        message: 'استجابة الخط الزمني غير صالحة. يُرجى إعادة المحاولة.',
      }),
    )
    render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)

    expect(await screen.findByText('استجابة الخط الزمني غير صالحة. يُرجى إعادة المحاولة.')).toBeTruthy()
    expect(screen.queryByText('الخط الزمني السريري')).toBeNull()
  })

  it('does not request patient data without read permission and shows server permission errors', async () => {
    state.me = meWith([])
    const deniedView = render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    expect(await screen.findByText(/لا تملك صلاحية قراءة الملف الطبي/)).toBeTruthy()
    expect(api.getPatient).not.toHaveBeenCalled()
    deniedView.unmount()

    state.me = meWith(clinicalPermissions)
    api.getPatientRecord.mockRejectedValueOnce(
      new ApiError({ status: 403, code: 'FORBIDDEN', message: 'لا تملك صلاحية قراءة هذا الملف.' }),
    )
    render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    expect(await screen.findByText('لا تملك صلاحية قراءة هذا الملف.')).toBeTruthy()
  })
})

describe('explicit encounter targeting (H-5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.getPatient.mockImplementation(async (id: string) => (id === otherPatient.id ? otherPatient : patient))
    api.getPatientRecord.mockResolvedValue(makeRecord())
    api.listMedications.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 200 } as never)
    api.listContraindicationChecks.mockResolvedValue({ items: [] } as never)
    api.addNote.mockResolvedValue({} as never)
    api.addDiagnosis.mockResolvedValue({} as never)
    api.createPrescription.mockResolvedValue({} as never)
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    state.me = meWith(clinicalPermissions)
  })

  it('consumes the ?encounter= query and never falls back to the signed encounter', async () => {
    render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    await waitForFile()

    expect(screen.getByText(/الزيارة المحددة للعمل/)).toBeTruthy()
    expect(screen.getByText(activeEncounterId)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'إضافة ملاحظة' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'وصفة جديدة' })).toBeTruthy()
  })

  it('sends the explicitly selected encounter id for note, diagnosis and prescription', async () => {
    render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    await waitForFile()

    fireEvent.click(screen.getByRole('button', { name: 'إضافة ملاحظة' }))
    fireEvent.change(screen.getByLabelText('النص'), { target: { value: 'ملاحظة سريرية حقيقية' } })
    fireEvent.change(screen.getByLabelText('السبب'), { target: { value: 'سبب إضافة الملاحظة' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => {
      expect(api.addNote).toHaveBeenCalledWith(activeEncounterId, expect.objectContaining({ body: 'ملاحظة سريرية حقيقية' }))
    })
    await screen.findByRole('button', { name: 'تشخيص' })

    fireEvent.click(screen.getByRole('button', { name: 'تشخيص' }))
    fireEvent.change(screen.getByLabelText('وصف التشخيص'), { target: { value: 'التهاب رئوي' } })
    fireEvent.change(screen.getByLabelText('السبب'), { target: { value: 'سبب تسجيل التشخيص' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => {
      expect(api.addDiagnosis).toHaveBeenCalledWith(activeEncounterId, expect.objectContaining({ description: 'التهاب رئوي' }))
    })
    await screen.findByRole('button', { name: 'وصفة جديدة' })

    fireEvent.click(screen.getByRole('button', { name: 'وصفة جديدة' }))
    fireEvent.change(screen.getByLabelText('سبب إنشاء الوصفة'), { target: { value: 'سبب إنشاء الوصفة الجديدة' } })
    fireEvent.click(screen.getByRole('button', { name: 'إنشاء' }))
    await waitFor(() => {
      expect(api.createPrescription).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: patient.id, encounterId: activeEncounterId }),
      )
    })
  })

  it('blocks forms for a signed encounter even when an older signed visit exists', async () => {
    render(<PatientFilePage patientMrn={patient.id} encounterId={oldSignedEncounterId} />)
    await waitForFile()

    expect(screen.getByText(/هذه الزيارة موقّعة وسجلها للقراءة فقط/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'إضافة ملاحظة' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'تشخيص' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'وصفة جديدة' })).toBeNull()
  })

  it('blocks an encounter that belongs to a different patient', async () => {
    render(<PatientFilePage patientMrn={patient.id} encounterId={otherPatientEncounterId} />)
    await waitForFile()

    expect(screen.getByText(/الزيارة المحددة غير موجودة في ملف هذا المريض/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'إضافة ملاحظة' })).toBeNull()
  })

  it('blocks missing and invalid encounter query values', async () => {
    const missing = render(<PatientFilePage patientMrn={patient.id} />)
    await waitForFile()
    expect(screen.getByText(/لا توجد زيارة طبية محددة للعمل/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'إضافة ملاحظة' })).toBeNull()
    missing.unmount()

    render(<PatientFilePage patientMrn={patient.id} encounterId="not-a-uuid" />)
    await waitForFile()
    expect(screen.getByText(/معرّف الزيارة في الرابط غير صالح/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'إضافة ملاحظة' })).toBeNull()
  })

  it('resets stale selection and form state when navigating between patients', async () => {
    api.getPatientRecord.mockImplementation(async (id: string) =>
      makeRecord(id === otherPatient.id ? { patient: otherPatient, sections: { encounters: [foreignEncounter] } } : {}),
    )
    const view = render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    await waitForFile()
    fireEvent.click(screen.getByRole('button', { name: 'إضافة ملاحظة' }))
    fireEvent.change(screen.getByLabelText('النص'), { target: { value: 'مسودة قديمة' } })
    expect((screen.getByLabelText('النص') as HTMLTextAreaElement).value).toBe('مسودة قديمة')

    view.rerender(<PatientFilePage patientMrn={otherPatient.id} encounterId={activeEncounterId} />)
    await waitFor(() => {
      expect(api.getPatientRecord).toHaveBeenCalledWith(otherPatient.id)
    })
    await waitForFile()
    expect(screen.getByText(/الزيارة المحددة غير موجودة في ملف هذا المريض/)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.addNote).not.toHaveBeenCalled()
  })
})
