import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../src/auth/AuthContext'
import type { Me } from '../src/auth/types'
import { LoginForm } from '../src/components/LoginForm'
import { authApi, resetCsrfCache } from '../src/lib/authApi'

const me: Me = {
  scope: 'tenant_staff',
  user: { id: 'synthetic-user', fullName: 'Synthetic Doctor' },
  memberships: [{ tenantId: 'synthetic-tenant', roleName: 'doctor', branchId: null }],
  activeTenantId: 'synthetic-tenant',
  landing: 'dashboard',
  mfa: { enabled: false, verifiedInSession: false, enrollmentRequired: false },
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

type FetchHarness = {
  loginStatus: number
  loginBody: unknown
  mfaStatus: number
  authenticated: boolean
}

function stubApi(harness: FetchHarness) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input)
    if (url.endsWith('/auth/csrf')) return jsonResponse({ csrfToken: 'csrf-token' })
    if (url.endsWith('/auth/me')) {
      return harness.authenticated ? jsonResponse(me) : jsonResponse({ code: 'AUTHENTICATION_REQUIRED', message: 'login required' }, 401)
    }
    if (url.endsWith('/auth/login')) {
      harness.loginBody = JSON.parse(String(init?.body ?? '{}')) as unknown
      if (harness.loginStatus !== 200) {
        return jsonResponse({ code: 'CREDENTIALS_INVALID', message: 'بيانات الدخول غير صحيحة.', fieldErrors: {} }, harness.loginStatus)
      }
      harness.authenticated = true
      return jsonResponse(harness.loginBody && 'identifier' in harness.loginBody ? { status: 'ok', landing: 'dashboard' } : { status: 'ok' })
    }
    if (url.endsWith('/auth/mfa/verify')) {
      if (harness.mfaStatus !== 200) {
        return jsonResponse({ code: 'MFA_INVALID', message: 'رمز المصادقة الثنائية غير صالح.', fieldErrors: {} }, harness.mfaStatus)
      }
      harness.authenticated = true
      return jsonResponse({ status: 'ok', landing: 'dashboard' })
    }
    if (url.endsWith('/auth/tenant')) return jsonResponse({ status: 'ok', tenantId: 'synthetic-tenant' })
    return jsonResponse({}, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderForm(onSuccess: (value: Me) => void) {
  return render(
    <AuthProvider>
      <LoginForm onSuccess={onSuccess} />
    </AuthProvider>,
  )
}

async function fillCredentials(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/رقم الهاتف أو البريد الإلكتروني/), 'doctor@synthetic.example')
  await user.type(screen.getByLabelText('كلمة المرور', { exact: true }), 'Synthetic-Password-2026!')
  await user.click(screen.getByRole('button', { name: /تسجيل الدخول/ }))
}

describe('LoginForm real API integration', () => {
  beforeEach(() => {
    resetCsrfCache()
    vi.unstubAllGlobals()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows a generic backend error and does not navigate on wrong credentials', async () => {
    stubApi({ loginStatus: 401, loginBody: undefined, mfaStatus: 200, authenticated: false })
    const onSuccess = vi.fn()
    renderForm(onSuccess)
    const user = userEvent.setup()
    await fillCredentials(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('بيانات الدخول غير صحيحة.')
    expect(onSuccess).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
  })

  it('converts a local phone number and calls onSuccess only after server verification', async () => {
    const harness: FetchHarness = { loginStatus: 200, loginBody: undefined, mfaStatus: 200, authenticated: false }
    stubApi(harness)
    const onSuccess = vi.fn()
    renderForm(onSuccess)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText(/رقم الهاتف أو البريد الإلكتروني/), '0551234567')
    await user.type(screen.getByLabelText('كلمة المرور', { exact: true }), 'Synthetic-Password-2026!')
    await user.click(screen.getByRole('button', { name: /تسجيل الدخول/ }))

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
    expect(harness.loginBody).toMatchObject({ identifier: '+966551234567' })
    expect(JSON.stringify(harness.loginBody)).not.toContain('csrf-token')
    expect(window.localStorage.length).toBe(0)
  })

  it('requires an MFA secret after a challenge and does not accept arbitrary credentials', async () => {
    let mfaAuthenticated = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrfToken: 'csrf-token' })
      if (url.endsWith('/auth/me')) {
        return mfaAuthenticated
          ? jsonResponse(me)
          : jsonResponse({ code: 'AUTHENTICATION_REQUIRED', message: 'login required' }, 401)
      }
      if (url.endsWith('/auth/login')) return jsonResponse({ status: 'mfa_required', challengeId: 'challenge-123' })
      if (url.endsWith('/auth/mfa/verify')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { code?: string }
        if (body.code !== '123456') return jsonResponse({ code: 'MFA_INVALID', message: 'رمز المصادقة الثنائية غير صالح.' }, 401)
        mfaAuthenticated = true
        return jsonResponse({ status: 'ok', landing: 'dashboard' })
      }
      return jsonResponse({}, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
    const onSuccess = vi.fn()
    renderForm(onSuccess)
    const user = userEvent.setup()
    await fillCredentials(user)

    const secretInput = await screen.findByLabelText(/رمز التحقق أو رمز الاستعادة/)
    expect(onSuccess).not.toHaveBeenCalled()
    await user.type(secretInput, '000000')
    await user.click(screen.getByRole('button', { name: /تأكيد التحقق/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('رمز المصادقة الثنائية غير صالح.')
    expect(onSuccess).not.toHaveBeenCalled()

    await user.clear(secretInput)
    await user.type(secretInput, '123456')
    await user.click(screen.getByRole('button', { name: /تأكيد التحقق/ }))
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
  })

  it('preserves an API-shaped error thrown from another module instance', async () => {
    vi.spyOn(authApi, 'login').mockRejectedValue({
      status: 401,
      code: 'CREDENTIALS_INVALID',
      message: 'بيانات الدخول غير صحيحة.',
      fieldErrors: {},
    })
    const onSuccess = vi.fn()
    renderForm(onSuccess)
    const user = userEvent.setup()
    await fillCredentials(user)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('بيانات الدخول غير صحيحة.')
    expect(alert).not.toHaveTextContent('حدث خطأ غير متوقع.')
    expect(onSuccess).not.toHaveBeenCalled()
  })
})
