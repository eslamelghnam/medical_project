import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetCsrfCache } from '../src/lib/authApi'
import { clinicApi } from '../src/lib/clinicApi'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('clinicApi', () => {
  beforeEach(() => {
    resetCsrfCache()
    vi.unstubAllGlobals()
  })

  it('queries tenant staff with server-side filters and omits empty values', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ items: [], total: 0 }))
    vi.stubGlobal('fetch', fetchMock)

    await clinicApi.listStaff({ page: 2, pageSize: 20, search: '', role: 'nurse', branchId: 'branch-1' })

    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toContain('/tenant/staff')
    expect(String(url)).toContain('page=2')
    expect(String(url)).toContain('role=nurse')
    expect(String(url)).toContain('branchId=branch-1')
    expect(String(url)).not.toContain('search=')
    expect(init).toMatchObject({ method: 'GET', credentials: 'include' })
  })

  it('returns one-time invitation tokens once and sends activation tokens in the body', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-phase5' }))
      .mockResolvedValueOnce(
        jsonResponse({
          status: 'ok',
          userId: 'user-1',
          membershipId: 'membership-1',
          activationToken: 'phase5-one-time-token-123456',
          expiresAt: '2026-12-01T00:00:00.000Z',
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-phase5' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok', userId: 'user-1', tenantId: 'tenant-1' }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await clinicApi.inviteStaff({
      fullName: 'Synthetic Nurse',
      email: 'nurse@synthetic.example',
      role: 'nurse',
      reason: 'Synthetic approved invitation',
    })

    expect(result.activationToken).toBe('phase5-one-time-token-123456')
    const inviteCall = fetchMock.mock.calls[1]!
    expect(String(inviteCall[0])).toContain('/tenant/staff/invitations')
    expect(String(inviteCall[0])).not.toContain('phase5-one-time-token-123456')
    expect(String(inviteCall[1]!.body)).not.toContain('phase5-one-time-token-123456')
    expect((inviteCall[1]!.headers as Headers).get('x-csrf-token')).toBe('csrf-phase5')

    resetCsrfCache()
    await clinicApi.activateStaff('phase5-one-time-token-123456', 'Synthetic-Password-2026!')
    const activationCall = fetchMock.mock.calls[3]!
    expect(String(activationCall[0])).toContain('/tenant/staff/invitations/activate')
    expect(String(activationCall[0])).not.toContain('phase5-one-time-token-123456')
    expect(String(activationCall[1]!.body)).toContain('phase5-one-time-token-123456')
  })

  it('sends CSRF-protected staff revocation and permission override removal', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-phase5' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok' }))
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-phase5' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok' }))
    vi.stubGlobal('fetch', fetchMock)

    await clinicApi.revokeStaff('membership-1', 'Synthetic access revocation')
    resetCsrfCache()
    await clinicApi.removePermissionOverride('membership-1', 'tenant.doctors.manage', 'Synthetic override removal')

    const revokeCall = fetchMock.mock.calls[1]!
    expect(String(revokeCall[0])).toContain('/tenant/staff/membership-1/revoke')
    expect(revokeCall[1]).toMatchObject({ method: 'POST', credentials: 'include' })

    const removeCall = fetchMock.mock.calls[3]!
    expect(String(removeCall[0])).toContain('/permission-overrides/tenant.doctors.manage')
    expect(removeCall[1]).toMatchObject({ method: 'DELETE', credentials: 'include' })
    expect(String(removeCall[1]!.body)).toContain('Synthetic override removal')
  })
})
