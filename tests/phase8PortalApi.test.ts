import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../src/lib/authApi'
import { portalApi } from '../src/lib/portalApi'

vi.mock('../src/lib/authApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/authApi')>()
  return { ...actual, apiRequest: vi.fn() }
})

const request = vi.mocked(apiRequest)
const patientId = '11111111-1111-4111-8111-111111111111'

describe('portalApi', () => {
  beforeEach(() => {
    request.mockReset()
    request.mockResolvedValue({} as never)
  })

  it('uses portal authentication endpoints and normalises the identifier', async () => {
    await portalApi.requestOtp(' Patient@Example.COM ')
    expect(request).toHaveBeenCalledWith('/portal/auth/otp/request', {
      method: 'POST',
      body: { identifier: 'patient@example.com' },
    })

    await portalApi.verifyOtp(' Patient@Example.COM ', ' 123456 ')
    expect(request).toHaveBeenCalledWith('/portal/auth/otp/verify', {
      method: 'POST',
      body: { identifier: 'patient@example.com', code: '123456' },
    })
  })

  it('scopes every clinical read and message write to the server-authorized patient id', async () => {
    const base = `/portal/patients/${encodeURIComponent(patientId)}`

    await portalApi.getMe()
    expect(request).toHaveBeenLastCalledWith('/portal/me')

    await portalApi.summary(patientId)
    expect(request).toHaveBeenLastCalledWith(`${base}/summary`)

    await portalApi.instructions(patientId)
    expect(request).toHaveBeenLastCalledWith(`${base}/instructions`)

    await portalApi.prescriptions(patientId)
    expect(request).toHaveBeenLastCalledWith(`${base}/prescriptions`)

    await portalApi.labs(patientId)
    expect(request).toHaveBeenLastCalledWith(`${base}/labs`)

    await portalApi.messages(patientId)
    expect(request).toHaveBeenLastCalledWith(`${base}/messages`)

    await portalApi.sendMessage(patientId, { body: 'سؤال سريري' })
    expect(request).toHaveBeenLastCalledWith(`${base}/messages`, {
      method: 'POST',
      body: { body: 'سؤال سريري' },
    })

    await portalApi.billing(patientId)
    expect(request).toHaveBeenLastCalledWith(`${base}/billing`)
  })
})
