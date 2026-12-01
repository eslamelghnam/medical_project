import { describe, expect, it } from 'vitest'
import { isInternalPaymentStatus, isProviderCode } from '../../src/payments/provider.js'
import {
  createPaymentProviderRegistry,
  PAYMENT_PROVIDER_NOT_CONFIGURED,
  noneProviderAdapter,
} from '../../src/payments/registry.js'

describe('provider-neutral payment registry', () => {
  it('rejects invalid provider codes and unknown internal statuses', () => {
    expect(isProviderCode('paymob')).toBe(true)
    expect(isProviderCode('Paymob')).toBe(false)
    expect(isProviderCode('bad code')).toBe(false)
    expect(isInternalPaymentStatus('paid')).toBe(true)
    expect(isInternalPaymentStatus('settled')).toBe(false)
  })

  it('keeps the none adapter fail-closed for every operation', async () => {
    await expect(noneProviderAdapter.verifyWebhook({ rawBody: Buffer.from('{}'), headers: {} })).rejects.toMatchObject({
      code: PAYMENT_PROVIDER_NOT_CONFIGURED,
      status: 503,
    })
    await expect(
      noneProviderAdapter.createCheckout({
        invoiceId: '00000000-0000-0000-0000-000000000001',
        tenantId: '00000000-0000-0000-0000-000000000002',
        amountMinor: 100,
        currencyCode: 'EGP',
        idempotencyKey: 'checkout-test',
        returnUrl: 'https://example.test/return',
        cancelUrl: 'https://example.test/cancel',
      }),
    ).rejects.toMatchObject({ code: PAYMENT_PROVIDER_NOT_CONFIGURED })
    await expect(noneProviderAdapter.fetchPayment('noop')).rejects.toMatchObject({
      code: PAYMENT_PROVIDER_NOT_CONFIGURED,
    })
    await expect(
      noneProviderAdapter.refund({
        providerPaymentRef: 'noop',
        amountMinor: 100,
        currencyCode: 'EGP',
        idempotencyKey: 'refund-test-key-0001',
        reason: 'Synthetic test only',
      }),
    ).rejects.toMatchObject({ code: PAYMENT_PROVIDER_NOT_CONFIGURED })
  })

  it('resolves only registered codes and never selects a concrete provider before D-19', () => {
    const registry = createPaymentProviderRegistry({}, {})
    expect(registry.configured().code).toBe('none')
    expect(registry.resolve('none').code).toBe('none')
    expect(() => registry.resolve('unknown-provider')).toThrow()
    expect(registry.availableCodes()).toEqual(['none'])
  })
})
