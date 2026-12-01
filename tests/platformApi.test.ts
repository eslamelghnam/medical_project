import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, resetCsrfCache } from '../src/lib/authApi'
import { platformApi } from '../src/lib/platformApi'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('platformApi', () => {
  beforeEach(() => {
    resetCsrfCache()
    vi.unstubAllGlobals()
  })

  it('reads dashboard metrics with session cookies and no CSRF mutation', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ status: 'ok', metrics: { totalClinics: 3 } }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await platformApi.dashboard()

    expect(result.metrics.totalClinics).toBe(3)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toContain('/platform/dashboard')
    expect(init).toMatchObject({ method: 'GET', credentials: 'include' })
    expect((init!.headers as Headers).has('x-csrf-token')).toBe(false)
  })

  it('sends CSRF-protected tenant creation and maps server field errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-123' }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: 'VALIDATION_ERROR',
            message: 'الطلب غير صالح.',
            fieldErrors: [{ field: 'slug', message: 'slug already exists' }],
          },
          400,
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      platformApi.createTenant({
        displayName: 'عيادة',
        slug: 'duplicate-clinic',
        timezone: 'Asia/Riyadh',
        currencyCode: 'SAR',
        planId: 'plan-1',
        reason: 'Synthetic approved creation',
      }),
    ).rejects.toBeInstanceOf(ApiError)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [, init] = fetchMock.mock.calls[1]!
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    expect((init!.headers as Headers).get('x-csrf-token')).toBe('csrf-123')
    expect(String(init!.body)).not.toContain('csrf-123')
  })

  it('sends a CSRF-protected owner-clinician toggle with an audited reason', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-789' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'tenant-1', ownerClinician: true }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await platformApi.setOwnerClinician('tenant-1', true, 'Synthetic approved enablement')

    expect(result.ownerClinician).toBe(true)
    const [url, init] = fetchMock.mock.calls[1]!
    expect(String(url)).toContain('/platform/tenants/tenant-1/owner-clinician')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    expect((init!.headers as Headers).get('x-csrf-token')).toBe('csrf-789')
    expect(JSON.parse(String(init!.body))).toEqual({ enabled: true, reason: 'Synthetic approved enablement' })
  })

  it('redeems a one-time activation token only in the request body', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-456' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok', userId: 'user-1', tenantId: 'tenant-1' }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await platformApi.activateOwner('one-time-token-value-123456', 'Synthetic-Password-2026!')

    expect(result.userId).toBe('user-1')
    const [url, init] = fetchMock.mock.calls[1]!
    expect(String(url)).toContain('/platform/owners/activate')
    expect(String(url)).not.toContain('one-time-token-value-123456')
    expect(String(init!.body)).toContain('one-time-token-value-123456')
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })

  it('omits empty filters and keeps pagination in query strings', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ items: [], total: 0 }))
    vi.stubGlobal('fetch', fetchMock)

    await platformApi.listUsers({ page: 2, pageSize: 20, search: '', scope: 'tenant' })

    const [url] = fetchMock.mock.calls[0]!
    expect(String(url)).toContain('page=2')
    expect(String(url)).toContain('pageSize=20')
    expect(String(url)).toContain('scope=tenant')
    expect(String(url)).not.toContain('search=')
  })
})
