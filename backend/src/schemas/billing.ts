import { z } from 'zod'

const isoDate = z
  .string()
  .min(4)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a valid ISO date')

const reason = z.string().trim().min(8, 'A reason is required').max(500)
const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code')
const invoiceStatus = z.enum(['draft', 'open', 'paid', 'failed', 'cancelled', 'refunded', 'partially_refunded'])
const subscriptionStatus = z.enum(['active', 'grace', 'suspended', 'expired', 'cancelled'])
const providerCode = z.string().regex(/^[a-z0-9_-]{2,32}$/, 'Invalid provider code')

export const billingListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  status: invoiceStatus.optional(),
  sort: z.enum(['issued', 'amount', 'status']).default('issued'),
  order: z.enum(['asc', 'desc']).default('desc'),
  tenantId: z.string().uuid().optional(),
  currencyCode: currencyCode.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
})

export const invoiceParamsSchema = z.strictObject({ invoiceId: z.string().uuid() })
export const subscriptionParamsSchema = z.strictObject({ subscriptionId: z.string().uuid() })
export const webhookParamsSchema = z.strictObject({ providerCode })

export const createInvoiceBodySchema = z.strictObject({
  subscriptionId: z.string().uuid(),
  currencyCode: currencyCode.optional(),
  notes: z.string().trim().max(500).optional(),
  issue: z.boolean().default(true),
})

export const transitionSubscriptionBodySchema = z
  .strictObject({
    status: subscriptionStatus,
    reason,
    extendDays: z.number().int().min(1).max(3650).optional(),
    paidInvoiceId: z.string().uuid().optional(),
  })
  .refine((value) => value.status !== 'expired' || value.extendDays === undefined, {
    message: 'Expired subscriptions cannot be extended',
  })
  .refine((value) => value.paidInvoiceId === undefined || value.status === 'active', {
    message: 'paidInvoiceId is only valid when activating a subscription',
  })

export const checkoutBodySchema = z.strictObject({
  returnUrl: z.string().url().max(500),
  cancelUrl: z.string().url().max(500),
})

export const refundBodySchema = z.strictObject({
  invoiceId: z.string().uuid(),
  amountMinor: z.number().int().min(1).max(1_000_000_000),
  reason,
})

export const revenueQuerySchema = z.strictObject({
  from: isoDate.optional(),
  to: isoDate.optional(),
  currencyCode: currencyCode.optional(),
  tenantId: z.string().uuid().optional(),
})

export type BillingListQuery = z.infer<typeof billingListQuerySchema>
export type CreateInvoiceInput = z.infer<typeof createInvoiceBodySchema>
export type TransitionSubscriptionInput = z.infer<typeof transitionSubscriptionBodySchema>
export type CheckoutInput = z.infer<typeof checkoutBodySchema>
export type RefundInput = z.infer<typeof refundBodySchema>
export type RevenueQuery = z.infer<typeof revenueQuerySchema>
