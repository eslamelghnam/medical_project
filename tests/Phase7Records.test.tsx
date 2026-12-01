import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../src/auth/types'
import { DoctorExamPanel } from '../src/components/clinical/DoctorExamPanel'
import { clinicApi } from '../src/lib/clinicApi'
import { clinicalApi } from '../src/lib/clinicalApi'
import type {
  ClinicalAllergySummary,
  ClinicalDocumentSummary,
  ClinicalObservationSummary,
  PatientRecord,
} from '../src/lib/clinicalApi'
import { PatientFilePage } from '../src/pages/PatientFilePage'
import { activeEncounterId, branches, makeRecord, meWith, patient, settings } from './fixtures'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({ useAuth: () => ({ me: state.me }) }))

vi.mock('../src/lib/clinicalApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/clinicalApi')>()
  return {
    ...actual,
    clinicalApi: {
      getPatient: vi.fn(),
      listPatients: vi.fn(),
      getPatientRecord: vi.fn(),
      listEncounters: vi.fn(),
      addNote: vi.fn(),
      addDiagnosis: vi.fn(),
      createPrescription: vi.fn(),
      signEncounter: vi.fn(),
      signPrescription: vi.fn(),
      addPrescriptionItem: vi.fn(),
      amendPrescription: vi.fn(),
      createLabOrder: vi.fn(),
      changeLabOrderStatus: vi.fn(),
      createAllergy: vi.fn(),
      verifyAllergy: vi.fn(),
      listObservations: vi.fn(),
      createObservation: vi.fn(),
      createDocument: vi.fn(),
    },
  }
})

vi.mock('../src/lib/clinicApi', () => ({
  clinicApi: { getSettings: vi.fn(), listBranches: vi.fn(), getSettingsForTenant: vi.fn() },
}))

const api = vi.mocked(clinicalApi)
const readPermissions = ['tenant.patients.read']
const writePermissions = [
  'tenant.patients.read',
  'tenant.encounters.create',
  'tenant.allergies.manage',
  'tenant.allergies.verify',
  'tenant.vitals.record',
  'tenant.patients.update',
]
const reason = 'تسجيل بيانات سريرية حقيقية للاختبار'

const verifiedAllergy: ClinicalAllergySummary = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  substance: 'البنسلين',
  severityCode: 'severe',
  criticalFlag: true,
  verifiedAt: '2026-02-01T10:00:00.000Z',
  supersededById: null,
  isVerified: true,
}
const unverifiedAllergy: ClinicalAllergySummary = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  substance: 'اللاتكس',
  severityCode: 'moderate',
  criticalFlag: false,
  verifiedAt: null,
  supersededById: null,
  isVerified: false,
}
const realObservation: ClinicalObservationSummary = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  code: 'systolic_bp',
  value: '120',
  unit: 'mmHg',
  sourceCode: 'real',
  isDemo: false,
  recordedAt: '2026-02-01T11:00:00.000Z',
  supersededById: null,
}
const demoObservation: ClinicalObservationSummary = {
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  code: 'heart_rate',
  value: '88',
  unit: 'bpm',
  sourceCode: 'demo',
  isDemo: true,
  recordedAt: '2026-02-01T11:05:00.000Z',
  supersededById: null,
}
const document: ClinicalDocumentSummary = {
  id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  title: 'تقرير صورة',
  categoryCode: 'imaging',
  documentDate: '2026-02-01',
  scanStatus: 'pending',
  uploadStatus: 'linked',
  downloadUrl: null,
}

const base = makeRecord()
const phase7Record: PatientRecord = {
  ...base,
  sections: {
    ...base.sections,
    allergies: [verifiedAllergy, unverifiedAllergy],
    observations: [realObservation, demoObservation],
    documents: [document],
  },
}

function setupFile(permissions: string[]) {
  vi.clearAllMocks()
  api.getPatient.mockResolvedValue(patient)
  api.getPatientRecord.mockResolvedValue(phase7Record)
  vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
  vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
  state.me = meWith(permissions)
}

describe('Phase 7 patient record tabs', () => {
  beforeEach(() => setupFile(readPermissions))

  it('shows allergies, real/demo observations, and metadata-only documents in separate tabs', async () => {
    render(<PatientFilePage patientMrn={patient.id} />)
    expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'الحساسيات' }))
    const allergyPanel = screen.getByRole('tabpanel')
    expect(within(allergyPanel).getByText('البنسلين')).toBeTruthy()
    expect(within(allergyPanel).getByText(/موثّقة في/)).toBeTruthy()
    expect(within(allergyPanel).getByText('غير موثّقة')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'القياسات' }))
    const observationPanel = screen.getByRole('tabpanel')
    expect(within(observationPanel).getByText('قياس حقيقي مسجّل')).toBeTruthy()
    expect(within(observationPanel).getByText('قيمة عرض تجريبي')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'المستندات' }))
    const documentPanel = screen.getByRole('tabpanel')
    expect(within(documentPanel).getByText('تقرير صورة')).toBeTruthy()
    expect(within(documentPanel).getByText('لا يوجد رابط تنزيل حالياً')).toBeTruthy()
  })

  it('prints API-backed record data and does not show a hardcoded safety claim', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    render(<PatientFilePage patientMrn={patient.id} />)
    expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'طباعة الملف' }))
    expect(printSpy).toHaveBeenCalledTimes(1)

    const sheet = screen.getByTestId('record-print-sheet')
    expect(within(sheet).getByText(/البنسلين/)).toBeTruthy()
    expect(within(sheet).getByText(/اللاتكس/)).toBeTruthy()
    expect(within(sheet).getByText(/قيمة عرض تجريبي/)).toBeTruthy()
    expect(within(sheet).getByText(/تقرير صورة/)).toBeTruthy()
    expect(within(sheet).getByText(/لا يُعد شهادة طبية/)).toBeTruthy()
    expect(screen.queryByText(/آمنة طبياً|مضمونة طبياً|شهادة سلامة/)).toBeNull()
    printSpy.mockRestore()
  })

  it('calls the verification endpoint with an explicit reason', async () => {
    setupFile(writePermissions)
    api.verifyAllergy.mockResolvedValue({} as never)
    render(<PatientFilePage patientMrn={patient.id} />)
    expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'الحساسيات' }))
    fireEvent.click(screen.getByRole('button', { name: 'توثيق الحساسية' }))
    fireEvent.change(screen.getByLabelText('سبب التوثيق'), { target: { value: reason } })
    fireEvent.click(screen.getByRole('button', { name: 'توثيق' }))

    await waitFor(() => {
      expect(api.verifyAllergy).toHaveBeenCalledWith(unverifiedAllergy.id, { reason })
    })
  })

  it('labels a demo observation clearly before sending it to the server', async () => {
    setupFile(writePermissions)
    api.createObservation.mockResolvedValue({} as never)
    render(<PatientFilePage patientMrn={patient.id} encounterId={activeEncounterId} />)
    expect(await screen.findByText('الخط الزمني السريري')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'القياسات' }))
    fireEvent.click(screen.getByRole('button', { name: 'تسجيل قياس' }))
    fireEvent.change(screen.getByLabelText('رمز القياس'), { target: { value: 'heart_rate' } })
    fireEvent.change(screen.getByLabelText('القيمة'), { target: { value: '92' } })
    fireEvent.change(screen.getByLabelText('الوحدة'), { target: { value: 'bpm' } })
    fireEvent.change(screen.getByLabelText('مصدر القياس'), { target: { value: 'demo' } })
    expect(screen.getByRole('alert').textContent).toContain('قيمة عرض تجريبي')
    fireEvent.change(screen.getByLabelText('السبب'), { target: { value: reason } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ القياس' }))

    await waitFor(() => {
      expect(api.createObservation).toHaveBeenCalledWith(
        expect.objectContaining({
          patientId: patient.id,
          encounterId: activeEncounterId,
          code: 'heart_rate',
          value: '92',
          sourceCode: 'demo',
        }),
      )
    })
  })
})

describe('Phase 7 doctor exam panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listEncounters.mockResolvedValue({
      items: makeRecord().sections.encounters ?? [],
      total: 2,
      page: 1,
      pageSize: 50,
    })
    api.listObservations.mockResolvedValue({
      items: [{ ...demoObservation, patientId: patient.id, encounterId: activeEncounterId, sourceLabel: 'قيمة عرض تجريبي' }],
      total: 1,
      page: 1,
      pageSize: 20,
    })
    api.createObservation.mockResolvedValue({} as never)
  })

  it('is hidden without the server-granted vitals permission', () => {
    state.me = meWith(['tenant.encounters.read'])
    render(<DoctorExamPanel />)
    expect(screen.queryByText('لوحة الفحص السريري')).toBeNull()
    expect(api.listEncounters).not.toHaveBeenCalled()
  })

  it('records an explicitly labeled real observation on the selected owned encounter', async () => {
    state.me = meWith(['tenant.vitals.record'])
    render(<DoctorExamPanel />)
    expect(await screen.findByText('لوحة الفحص السريري')).toBeTruthy()
    expect((await screen.findAllByText('قيمة عرض تجريبي')).length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText('رمز القياس'), { target: { value: 'systolic_bp' } })
    fireEvent.change(screen.getByLabelText('القيمة'), { target: { value: '118' } })
    fireEvent.change(screen.getByLabelText('الوحدة'), { target: { value: 'mmHg' } })
    fireEvent.change(screen.getByLabelText('السبب'), { target: { value: reason } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ القياس' }))

    await waitFor(() => {
      expect(api.createObservation).toHaveBeenCalledWith(
        expect.objectContaining({
          patientId: patient.id,
          encounterId: activeEncounterId,
          sourceCode: 'real',
        }),
      )
    })
  })
})
