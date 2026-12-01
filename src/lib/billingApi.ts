import { apiRequest } from './authApi'

export type BillingInvoiceStatus =
  | 'draft'
  | 'open'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refunded'
  | 'partially_refunded'

export type BillingInvoice = {
  id: string
  invoiceNo: string
  tenantId: string
  tenantName: string | null
  subscriptionId: string
  planId: string
  planName: string | null
  status: BillingInvoiceStatus
  currencyCode: string
  amountMinor: number
  refundedMinor: number
  attemptCount: number
  periodStart: string
  periodEnd: string
  issuedAt: string
  dueAt: string | null
  paidAt: string | null
  cancelledAt: string | null
  cancellationReason: string | null
  providerCode: string | null
  providerPaymentRef: string | null
  notes: string | null
  createdAt: string
}

export type BillingAttempt = {
  id: string
  attemptNo: number
  status: 'pending' | 'succeeded' | 'failed' | 'abandoned'
  providerCode: string
  providerPaymentRef: string | null
  failureCode: string | null
  attemptedAt: string
  completedAt: string | null
}

export type BillingRefund = {
  id: string
  invoiceId: string
  amountMinor: number
  currencyCode: string
  status: 'requested' | 'succeeded' | 'failed'
  reason: string
  providerCode: string
  providerRefundRef: string | null
  requestedAt: string
  processedAt: string | null
}

export type BillingInvoiceDetail = {
  invoice: BillingInvoice
  attempts: BillingAttempt[]
  refunds: BillingRefund[]
}

export type BillingInvoiceList = {
  items: BillingInvoice[]
  total: number
  page: number
  pageSize: number
}

export type BillingSummary = {
  scope: 'platform' | 'tenant'
  subscription: {
    id: string
    planId: string
    planCode: string
    planName: string
    status: string
    startsAt: string
    expiresAt: string
    priceMinor: number
    currencyCode: string
    billingInterval: string
  } | null
  invoiceCounts: {
    open: number
    paid: number
    failed: number
    refunded: number
  }
  providerConfigured: boolean
  providerCode: string
}

export type BillingRevenueRow = {
  currencyCode: string
  grossMinor: number
  refundedMinor: number
  netMinor: number
  paidInvoiceCount: number
  refundCount: number
}

export type BillingListParams = {
  page?: number
  pageSize?: number
  status?: BillingInvoiceStatus
  sort?: 'issued' | 'amount' | 'status'
  order?: 'asc' | 'desc'
  tenantId?: string
  currencyCode?: string
}

export type CreateInvoiceInput = {
  subscriptionId: string
  currencyCode?: string
  notes?: string
  issue?: boolean
}

export type RefundInput = {
  invoiceId: string
  amountMinor: number
  reason: string
}

export type RefundResult = {
  status: 'succeeded' | 'failed'
  providerRefundRef?: string
}

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ''
}

/** Browser client for the provider-neutral billing API. No provider secret or card data is ever accepted here. */
export const billingApi = {
  summary: () => apiRequest<BillingSummary>('/billing/summary'),
  listInvoices: (params: BillingListParams = {}) =>
    apiRequest<BillingInvoiceList>(`/billing/invoices${queryString(params)}`),
  getInvoice: (invoiceId: string) => apiRequest<BillingInvoiceDetail>(`/billing/invoices/${invoiceId}`),
  createInvoice: (input: CreateInvoiceInput) =>
    apiRequest<BillingInvoiceDetail>('/billing/invoices', { method: 'POST', body: input }),
  checkout: (invoiceId: string, returnUrl: string, cancelUrl: string) =>
    apiRequest<{ providerCode: string; checkoutId: string; checkoutUrl: string }>(
      `/billing/invoices/${invoiceId}/checkout`,
      { method: 'POST', body: { returnUrl, cancelUrl } },
    ),
  expireSubscriptions: () => apiRequest<{ expired: number }>('/billing/subscriptions/expire', { method: 'POST' }),
  generateRenewals: () =>
    apiRequest<{ scanned: number; created: number }>('/billing/subscriptions/generate-renewals', {
      method: 'POST',
    }),
  processNotifications: () =>
    apiRequest<{ scanned: number; delivered: number; unavailable: boolean }>('/billing/notifications/process', {
      method: 'POST',
    }),
  requestRefund: (input: RefundInput) =>
    apiRequest<RefundResult>('/billing/refunds', { method: 'POST', body: input }),
  revenue: () => apiRequest<BillingRevenueRow[]>('/billing/revenue'),
}
