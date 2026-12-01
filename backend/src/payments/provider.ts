/**
 * Provider-neutral payment contract. Domain services only see these fixed
 * internal statuses and opaque provider references; no card field, secret,
 * provider URL or provider-specific event name belongs in this module.
 */

export const PAYMENT_INTERNAL_STATUSES = [
  'pending',
  'authorized',
  'paid',
  'failed',
  'canceled',
  'refunded',
  'partially_refunded',
] as const

export type PaymentInternalStatus = (typeof PAYMENT_INTERNAL_STATUSES)[number]

export const PROVIDER_CODE_PATTERN = /^[a-z0-9_-]{2,32}$/

export type PaymentProviderMode = 'sandbox' | 'live'

export type ProviderWebhookInput = {
  rawBody: Buffer
  headers: Readonly<Record<string, string | string[] | undefined>>
}

/** Minimum verified fact set a concrete adapter may return. */
export type ProviderEvent = {
  providerCode: string
  providerEventId: string
  eventType: string
  internalStatus: PaymentInternalStatus
  /** Internal invoice id only when the provider metadata carried it. Always re-validated server-side. */
  invoiceId?: string
  providerPaymentRef?: string
  providerRefundRef?: string
  amountMinor?: number
  currencyCode?: string
  happenedAt?: string
}

export type ProviderCheckoutInput = {
  invoiceId: string
  tenantId: string
  amountMinor: number
  currencyCode: string
  idempotencyKey: string
  returnUrl: string
  cancelUrl: string
}

export type ProviderCheckout = {
  providerCode: string
  checkoutId: string
  checkoutUrl: string
  mode: PaymentProviderMode
  expiresAt?: string
}

export type ProviderPaymentStatus = {
  providerPaymentRef: string
  internalStatus: PaymentInternalStatus
  amountMinor?: number
  currencyCode?: string
}

export type ProviderRefundInput = {
  providerPaymentRef: string
  amountMinor: number
  currencyCode: string
  idempotencyKey: string
  reason: string
}

export type ProviderRefund = {
  providerCode: string
  providerRefundRef: string
  internalStatus: Extract<PaymentInternalStatus, 'refunded' | 'partially_refunded' | 'failed'>
}

export interface PaymentProviderAdapter {
  readonly code: string
  readonly mode: PaymentProviderMode
  /** Must verify the raw body before any event is returned. Invalid signatures return null. */
  verifyWebhook(input: ProviderWebhookInput): Promise<ProviderEvent | null>
  createCheckout(input: ProviderCheckoutInput): Promise<ProviderCheckout>
  fetchPayment(providerPaymentRef: string): Promise<ProviderPaymentStatus>
  refund(input: ProviderRefundInput): Promise<ProviderRefund>
}

export function isInternalPaymentStatus(value: unknown): value is PaymentInternalStatus {
  return typeof value === 'string' && (PAYMENT_INTERNAL_STATUSES as readonly string[]).includes(value)
}

export function isProviderCode(value: unknown): value is string {
  return typeof value === 'string' && PROVIDER_CODE_PATTERN.test(value)
}
