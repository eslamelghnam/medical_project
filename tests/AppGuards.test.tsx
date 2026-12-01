import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from '../src/App'
import { resetCsrfCache } from '../src/lib/authApi'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('App route guards', () => {
  beforeEach(() => {
    resetCsrfCache()
    vi.unstubAllGlobals()
    window.location.hash = '#/login'
  })

  it('never renders a privileged dashboard without server-verified identity', async () => {
    window.location.hash = '#/dashboard'
    const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input)
      if (url.endsWith('/auth/me')) return jsonResponse({ code: 'AUTHENTICATION_REQUIRED', message: 'login required' }, 401)
      return jsonResponse({}, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<App />)

    expect(await screen.findByLabelText(/رقم الهاتف أو البريد الإلكتروني/)).toBeInTheDocument()
    expect(screen.queryByLabelText('تحديث قائمة الانتظار')).not.toBeInTheDocument()
    expect(window.localStorage.length).toBe(0)
  })
})
