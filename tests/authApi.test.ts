import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, authApi, resetCsrfCache } from '../src/lib/authApi'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('authApi', () => {
  beforeEach(() => {
    resetCsrfCache()
    vi.unstubAllGlobals()
  })

  it('uses a CSRF cookie/header and never stores tokens in browser storage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'signed-csrf-token' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'mfa_required', challengeId: 'challenge-123' }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await authApi.login('doctor@synthetic.example', 'Synthetic-Password-2026!')

    expect(result).toEqual({ status: 'mfa_required', challengeId: 'challenge-123' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [, csrfInit] = fetchMock.mock.calls[0]!
    expect(csrfInit).toMatchObject({ method: 'GET', credentials: 'include' })
    const [loginUrl, loginInit] = fetchMock.mock.calls[1]!
    expect(String(loginUrl)).toContain('/auth/login')
    expect(loginInit).toMatchObject({ method: 'POST', credentials: 'include' })
    const headers = loginInit!.headers as Headers
    expect(headers.get('x-csrf-token')).toBe('signed-csrf-token')
    expect(JSON.stringify(loginInit!.body)).not.toContain('signed-csrf-token')
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })

  it('reuses the CSRF token for subsequent mutations', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'cached-token' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok', landing: 'dashboard' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok' }))
    vi.stubGlobal('fetch', fetchMock)

    await authApi.login('doctor@synthetic.example', 'Synthetic-Password-2026!')
    await authApi.logout()

    expect(fetchMock).toHaveBeenCalledTimes(3)
    const headers = fetchMock.mock.calls[2]![1]!.headers as Headers
    expect(headers.get('x-csrf-token')).toBe('cached-token')
  })

  it('adopts a CSRF token rotated by the server during login', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'before-login' }))
      .mockResolvedValueOnce(
        jsonResponse({ status: 'ok', landing: 'settings' }, 200, { 'x-csrf-token': 'after-login' }),
      )
      .mockResolvedValueOnce(jsonResponse({ status: 'ok' }))
    vi.stubGlobal('fetch', fetchMock)

    await authApi.login('admin.alpha@synthetic.example', 'Synthetic-Test-Password-2026!')
    await authApi.logout()

    expect(fetchMock).toHaveBeenCalledTimes(3)
    const headers = fetchMock.mock.calls[2]![1]!.headers as Headers
    expect(headers.get('x-csrf-token')).toBe('after-login')
  })

  it('starts and activates TOTP enrollment through CSRF-protected requests', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'enroll-csrf' }))
      .mockResolvedValueOnce(
        jsonResponse({ secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/Eyadaty:owner?secret=JBSWY3DPEHPK3PXP' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ status: 'ok', recoveryCodes: ['code-one', 'code-two'] }, 200, {
          'x-csrf-token': 'activated-csrf',
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const enrollment = await authApi.enrollTotp()
    expect(enrollment.secret).toBe('JBSWY3DPEHPK3PXP')
    const activation = await authApi.activateTotp('123456')
    expect(activation.recoveryCodes).toEqual(['code-one', 'code-two'])

    expect(fetchMock).toHaveBeenCalledTimes(3)
    const [enrollUrl, enrollInit] = fetchMock.mock.calls[1]!
    expect(String(enrollUrl)).toContain('/auth/mfa/totp/enroll')
    expect((enrollInit!.headers as Headers).get('x-csrf-token')).toBe('enroll-csrf')
    const [activateUrl, activateInit] = fetchMock.mock.calls[2]!
    expect(String(activateUrl)).toContain('/auth/mfa/totp/activate')
    expect((activateInit!.headers as Headers).get('x-csrf-token')).toBe('enroll-csrf')
    expect(JSON.parse(String(activateInit!.body))).toEqual({ code: '123456' })
  })

  it('maps problem+json errors without leaking response secrets', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'token' }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            type: 'https://errors.eyadatypro.com/credentials-invalid',
            code: 'CREDENTIALS_INVALID',
            message: 'بيانات الدخول غير صحيحة.',
            fieldErrors: {},
          },
          401,
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await expect(authApi.login('unknown@synthetic.example', 'wrong')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'CREDENTIALS_INVALID',
      message: 'بيانات الدخول غير صحيحة.',
    })
  })

  it('invalidates the cached CSRF token when the server rejects it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'stale' }))
      .mockResolvedValueOnce(jsonResponse({ code: 'CSRF_INVALID', message: 'csrf' }, 403))
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'fresh' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(authApi.logout()).rejects.toBeInstanceOf(ApiError)
    await authApi.logout()

    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('maps a blocked CSRF fetch to a visible network ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(authApi.login('admin@synthetic.example', 'password')).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'تعذر الاتصال بالخادم. تحقق من تشغيل الخدمة.',
    })
  })
})
