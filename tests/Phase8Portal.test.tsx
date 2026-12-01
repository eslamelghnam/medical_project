import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { portalApi } from '../src/lib/portalApi'
import { PatientPortalPage } from '../src/pages/PatientPortalPage'

vi.mock('../src/lib/portalApi', () => ({
  portalApi: {
    requestOtp: vi.fn(),
    verifyOtp: vi.fn(),
    getMe: vi.fn(),
    logout: vi.fn(),
    summary: vi.fn(),
    instructions: vi.fn(),
    prescriptions: vi.fn(),
    labs: vi.fn(),
    messages: vi.fn(),
    sendMessage: vi.fn(),
    billing: vi.fn(),
  },
}))

const api = vi.mocked(portalApi)
const patientId = '11111111-1111-4111-8111-111111111111'
const tenantId = '22222222-2222-4222-8222-222222222222'
const account = { patientId, tenantId, relationshipCode: 'self' }

function mockPortalData() {
  api.getMe.mockResolvedValue({ status: 'ok', user: { id: 'user-1' }, patients: [account] } as never)
  api.summary.mockResolvedValue({
    patient: { patientId, fullName: 'مريض البوابة', mrn: 'MRN-8', registeredAt: '2026-01-01T00:00:00.000Z' },
    relationshipCode: 'self',
    signedVisitCount: 1,
  } as never)
  api.instructions.mockResolvedValue({
    items: [{
      id: 'note-1',
      noteType: 'plan',
      body: 'استمر على الخطة الموقعة',
      signedAt: '2026-01-02T00:00:00.000Z',
      visitAt: '2026-01-02T00:00:00.000Z',
    }],
  } as never)
  api.prescriptions.mockResolvedValue({
    items: [{
      id: 'rx-1',
      status: 'active',
      prescribedAt: '2026-01-02T00:00:00.000Z',
      signedAt: '2026-01-02T00:00:00.000Z',
      notes: null,
      items: [{
        medicationName: 'دواء موثق',
        strength: '5mg',
        dose: 'قرص واحد',
        routeCode: 'oral',
        frequencyCode: 'daily',
        durationDays: 30,
        instructions: null,
      }],
    }],
  } as never)
  api.labs.mockResolvedValue({
    items: [{
      id: 'lab-1',
      testName: 'صورة دم كاملة',
      testCode: 'CBC',
      valueText: '7.2',
      unit: 'g/dL',
      referenceRange: '6-8',
      flagCode: 'normal',
      verifiedAt: '2026-01-03T00:00:00.000Z',
    }],
  } as never)
  api.messages.mockResolvedValue({ items: [] } as never)
  api.sendMessage.mockResolvedValue({
    id: 'message-1',
    senderRole: 'patient',
    subject: null,
    body: 'سؤال سريري للطبيب',
    sentAt: '2026-01-04T00:00:00.000Z',
  } as never)
  api.billing.mockResolvedValue({
    status: 'not_available',
    items: [],
    message: 'الفوترة الإلكترونية للبوابة ستُفعّل في مرحلة لاحقة؛ لا توجد فواتير متاحة حالياً.',
  } as never)
}

describe('Phase 8 patient portal frontend', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState({}, '', '#/portal')
    mockPortalData()
  })

  it('uses only server-authorized patient ids, even with a tampered URL', async () => {
    window.history.replaceState({}, '', `#/portal?patient=other-patient`)
    window.localStorage.setItem('portalPatientId', 'other-patient')

    render(<PatientPortalPage />)
    expect(await screen.findByText('مريض البوابة')).toBeTruthy()

    expect(api.getMe).toHaveBeenCalledTimes(1)
    for (const method of [api.summary, api.instructions, api.prescriptions, api.labs, api.messages, api.billing]) {
      expect(method).toHaveBeenCalledWith(patientId)
      expect(method).not.toHaveBeenCalledWith('other-patient')
    }
    expect(screen.queryByText(/تجريبي/)).toBeNull()
  })

  it('shows signed prescriptions and verified labs only', async () => {
    render(<PatientPortalPage />)
    await screen.findByText('مريض البوابة')

    fireEvent.click(screen.getByRole('tab', { name: /الوصفات|روشتاتي/ }))
    expect(await screen.findByText('دواء موثق')).toBeTruthy()
    expect(screen.getByText('فعالة')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: /نتائج التحاليل/ }))
    expect(await screen.findByText('صورة دم كاملة')).toBeTruthy()
    expect(screen.getByText('7.2')).toBeTruthy()
  })

  it('sends questions through the real portal API', async () => {
    render(<PatientPortalPage />)
    await screen.findByText('مريض البوابة')

    fireEvent.click(screen.getByRole('tab', { name: /اسأل طبيبك/ }))
    fireEvent.change(await screen.findByLabelText(/سؤالك للطبيب المعالج/), {
      target: { value: 'سؤال سريري للطبيب' },
    })
    fireEvent.click(screen.getByRole('button', { name: /إرسال الرسالة/ }))

    await waitFor(() => {
      expect(api.sendMessage).toHaveBeenCalledWith(patientId, { body: 'سؤال سريري للطبيب' })
    })
    expect(await screen.findByText('تم إرسال رسالتك إلى العيادة.')).toBeTruthy()
  })

  it('shows the login screen without exposing records when the session is absent', async () => {
    api.getMe.mockRejectedValueOnce(new Error('غير مصرح'))
    render(<PatientPortalPage />)
    expect(await screen.findByText('دخول بوابة المريض')).toBeTruthy()
    expect(api.summary).not.toHaveBeenCalled()
    expect(api.labs).not.toHaveBeenCalled()
  })
})
