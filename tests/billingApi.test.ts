import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, resetCsrfCache } from '../src/lib/authApi'
import { billingApi } from '../src/lib/billingApi'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('billingApi', () => {
  beforeEach(() => {
    resetCsrfCache()
    vi.unstubAllGlobals()
  })

  it('reads provider-neutral summary and invoices with session cookies only', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ scope: 'platform', providerConfigured: false, providerCode: 'none' }))
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0, page: 1, pageSize: 10 }))
    vi.stubGlobal('fetch', fetchMock)

    const summary = await billingApi.summary()
    const invoices = await billingApi.listInvoices({ page: 2, pageSize: 5, status: 'open', sort: 'amount' })

    expect(summary.providerConfigured).toBe(false)
    expect(invoices.total).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [summaryUrl, summaryInit] = fetchMock.mock.calls[0]!
    expect(String(summaryUrl)).toContain('/billing/summary')
    expect(summaryInit).toMatchObject({ method: 'GET', credentials: 'include' })
    expect((summaryInit!.headers as Headers).has('x-csrf-token')).toBe(false)
    const [invoiceUrl] = fetchMock.mock.calls[1]!
    expect(String(invoiceUrl)).toContain('/billing/invoices?page=2&pageSize=5&status=open&sort=amount')
  })

  it('creates an invoice from server-owned subscription data without accepting an amount', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-token' }))
      .mockResolvedValueOnce(jsonResponse({ invoice: { id: 'invoice-1' }, attempts: [], refunds: [] }, 201))
    vi.stubGlobal('fetch', fetchMock)

    await billingApi.createInvoice({ subscriptionId: 'subscription-1', notes: 'الفاتورة الشهرية' })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [url, init] = fetchMock.mock.calls[1]!
    expect(String(url)).toContain('/billing/invoices')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    expect((init!.headers as Headers).get('x-csrf-token')).toBe('csrf-token')
    expect(JSON.parse(String(init!.body))).toEqual({
      subscriptionId: 'subscription-1',
      notes: 'الفاتورة الشهرية',
    })
  })

  it('sends checkout and refund requests through CSRF-protected POST', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-token' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'unavailable', code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' }, 503))
      .mockResolvedValueOnce(jsonResponse({ status: 'unavailable', code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' }, 503))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      billingApi.checkout('invoice-1', 'https://app.example/return', 'https://app.example/cancel'),
    ).rejects.toMatchObject({ status: 503, code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' } satisfies Partial<ApiError>)
    await expect(
      billingApi.requestRefund({ invoiceId: 'invoice-1', amountMinor: 500, reason: 'خطأ في التحصيل' }),
    ).rejects.toMatchObject({ status: 503, code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' } satisfies Partial<ApiError>)

    expect(fetchMock).toHaveBeenCalledTimes(3)
    const [checkoutUrl, checkoutInit] = fetchMock.mock.calls[1]!
    expect(String(checkoutUrl)).toContain('/billing/invoices/invoice-1/checkout')
    expect(JSON.parse(String(checkoutInit!.body))).toEqual({
      returnUrl: 'https://app.example/return',
      cancelUrl: 'https://app.example/cancel',
    })
    const [refundUrl, refundInit] = fetchMock.mock.calls[2]!
    expect(String(refundUrl)).toContain('/billing/refunds')
    expect(JSON.parse(String(refundInit!.body))).toEqual({
      invoiceId: 'invoice-1',
      amountMinor: 500,
      reason: 'خطأ في التحصيل',
    })
  })

  it('parses net revenue rows as a server array', async () => {
    const rows = [
      { currencyCode: 'EGP', grossMinor: 10000, refundedMinor: 2000, netMinor: 8000, paidInvoiceCount: 2, refundCount: 1 },
    ]
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(rows))
    vi.stubGlobal('fetch', fetchMock)

    const revenue = await billingApi.revenue()

    expect(revenue).toHaveLength(1)
    expect(revenue[0]!.netMinor).toBe(8000)
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/billing/revenue')
  })
})
