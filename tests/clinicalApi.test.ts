import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../src/lib/authApi'
import { clinicalApi } from '../src/lib/clinicalApi'

vi.mock('../src/lib/authApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/authApi')>()
  return { ...actual, apiRequest: vi.fn() }
})

const request = vi.mocked(apiRequest)

describe('clinicalApi', () => {
  beforeEach(() => {
    request.mockReset()
    request.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 } as never)
  })

  it('uses the tenant clinical endpoints for every resource', async () => {
    await clinicalApi.listPatients({ search: 'Phase6', page: 2 })
    expect(request).toHaveBeenCalledWith('/tenant/patients?search=Phase6&page=2')

    await clinicalApi.createPatient({ fullName: 'Synthetic Patient', reason: 'Synthetic registration' })
    expect(request).toHaveBeenLastCalledWith('/tenant/patients', {
      method: 'POST',
      body: { fullName: 'Synthetic Patient', reason: 'Synthetic registration' },
    })

    request.mockResolvedValueOnce({
      patient: { id: '11111111-1111-4111-8111-111111111111' },
      sections: {},
      timeline: [],
    })
    await clinicalApi.getPatientRecord('11111111-1111-4111-8111-111111111111')
    expect(request).toHaveBeenLastCalledWith('/tenant/patients/11111111-1111-4111-8111-111111111111/record')

    await clinicalApi.checkInAppointment('22222222-2222-4222-8222-222222222222')
    expect(request).toHaveBeenLastCalledWith('/tenant/appointments/22222222-2222-4222-8222-222222222222/check-in', {
      method: 'POST',
      body: {},
    })

    await clinicalApi.signEncounter('33333333-3333-4333-8333-333333333333', 'Synthetic sign reason')
    expect(request).toHaveBeenLastCalledWith('/tenant/encounters/33333333-3333-4333-8333-333333333333/sign', {
      method: 'POST',
      body: { reason: 'Synthetic sign reason' },
    })

    await clinicalApi.amendPrescription('44444444-4444-4444-8444-444444444444', {
      action: 'void',
      reason: 'Synthetic correction reason',
    })
    expect(request).toHaveBeenLastCalledWith('/tenant/prescriptions/44444444-4444-4444-8444-444444444444/amend', {
      method: 'POST',
      body: { action: 'void', reason: 'Synthetic correction reason' },
    })

    await clinicalApi.changeLabOrderStatus('55555555-5555-4555-8555-555555555555', 'completed', 'Synthetic status reason')
    expect(request).toHaveBeenLastCalledWith('/tenant/lab-orders/55555555-5555-4555-8555-555555555555/status', {
      method: 'POST',
      body: { status: 'completed', reason: 'Synthetic status reason' },
    })
  })

  it('omits empty query values so the server sees only real filters', async () => {
    await clinicalApi.listAppointments({ date: '', patientId: undefined, status: 'waiting', pageSize: 20 })
    expect(request).toHaveBeenCalledWith('/tenant/appointments?status=waiting&pageSize=20')
  })

  it('accepts only the canonical kind/id/at/label timeline contract', async () => {
    const valid = [
      { kind: 'note', id: 'note-1', at: '2026-01-02T10:00:00.000Z', label: 'examination' },
      { kind: 'lab_order', id: 'lab-1', at: null, label: 'ordered' },
    ]
    request.mockResolvedValueOnce(valid)
    expect(await clinicalApi.getPatientTimeline('patient-1')).toEqual(valid)

    request.mockResolvedValueOnce([{ kind: 'note', entityId: 'note-1', occurredAt: '2026-01-02T10:00:00.000Z', label: 'examination' }])
    await expect(clinicalApi.getPatientTimeline('patient-1')).rejects.toMatchObject({
      code: 'INVALID_TIMELINE_RESPONSE',
      message: 'استجابة الخط الزمني غير صالحة. يُرجى إعادة المحاولة.',
    })

    request.mockResolvedValueOnce({
      patient: { id: 'patient-1' },
      sections: {},
      timeline: [{ kind: 'note', id: 'note-1', at: '2026-01-02T10:00:00.000Z', label: 'examination', extra: true }],
    })
    await expect(clinicalApi.getPatientRecord('patient-1')).rejects.toMatchObject({
      code: 'INVALID_TIMELINE_RESPONSE',
    })
  })
})
