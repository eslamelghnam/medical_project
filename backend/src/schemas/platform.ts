import { z } from 'zod'

const isoDate = z
  .string()
  .min(4)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a valid ISO date')

const reason = z.string().trim().min(8, 'A reason is required').max(500)

const planLimits = z
  .object({
    doctors: z.number().int().min(0).max(100_000).optional(),
    staff: z.number().int().min(0).max(100_000).optional(),
    patients: z.number().int().min(0).max(10_000_000).optional(),
    branches: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()

const code = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/, 'Code must use letters, numbers, hyphens, or underscores')

const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code')

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(120).optional(),
  status: z.string().max(32).optional(),
  sort: z.enum(['name', 'created', 'status', 'expiry']).optional(),
  scope: z.enum(['all', 'platform', 'tenant']).optional(),
  tenantId: z.string().uuid().optional(),
})

export const uuidParamsSchema = z.strictObject({ id: z.string().uuid() })
export const tenantAndSubscriptionParamsSchema = z.strictObject({
  tenantId: z.string().uuid(),
})
export const subscriptionParamsSchema = z.strictObject({
  subscriptionId: z.string().uuid(),
})

export const createPlanBodySchema = z.strictObject({
  code,
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional(),
  billingInterval: z.enum(['monthly', 'yearly']),
  priceMinor: z.number().int().min(0).max(1_000_000_000),
  currencyCode,
  trialDays: z.number().int().min(0).max(365).default(14),
  features: z.array(z.string().trim().min(1).max(120)).max(40).default([]),
  limits: planLimits.default({}),
})

export const updatePlanBodySchema = z
  .strictObject({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    billingInterval: z.enum(['monthly', 'yearly']).optional(),
    priceMinor: z.number().int().min(0).max(1_000_000_000).optional(),
    currencyCode: currencyCode.optional(),
    trialDays: z.number().int().min(0).max(365).optional(),
    features: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
    limits: planLimits.optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required')

export const createTenantBodySchema = z.strictObject({
  displayName: z.string().trim().min(2).max(200),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+){1,39}$/, 'Slug must use lowercase letters, numbers, and hyphens'),
  timezone: z.string().trim().min(2).max(64).default('Asia/Riyadh'),
  currencyCode,
  countryCode: z.string().regex(/^[A-Z]{2}$/, 'Country must be a 2-letter ISO code').optional(),
  planId: z.string().uuid(),
  ownerClinician: z.boolean().default(false),
  reason,
})

export const updateTenantBodySchema = z
  .strictObject({
    displayName: z.string().trim().min(2).max(200).optional(),
    timezone: z.string().trim().min(2).max(64).optional(),
    currencyCode: currencyCode.optional(),
    countryCode: z.string().regex(/^[A-Z]{2}$/, 'Country must be a 2-letter ISO code').optional(),
    reason,
  })
  .refine(
    (value) => Boolean(value.displayName || value.timezone || value.currencyCode || value.countryCode),
    'At least one editable field is required',
  )

export const changeTenantStatusBodySchema = z.strictObject({
  status: z.enum(['active', 'suspended']),
  reason,
})

export const setOwnerClinicianBodySchema = z.strictObject({
  enabled: z.boolean(),
  reason,
})

export const createOwnerBodySchema = z.strictObject({
  tenantId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(254),
  reason,
})

export const activateOwnerBodySchema = z.strictObject({
  token: z.string().trim().min(20).max(128),
  password: z.string().min(8).max(128),
})

export const createSubscriptionBodySchema = z
  .strictObject({
    planId: z.string().uuid(),
    status: z.enum(['trial', 'active']),
    startsAt: isoDate.optional(),
    expiresAt: isoDate.optional(),
    reason,
  })
  .refine(
    (value) => value.status === 'trial' || Boolean(value.expiresAt),
    'An expiration date is required for active subscriptions',
  )

export const changeSubscriptionStatusBodySchema = z.strictObject({
  status: z.enum(['active', 'grace', 'suspended', 'expired', 'cancelled']),
  reason,
})

export const changeUserStatusBodySchema = z.strictObject({
  status: z.enum(['active', 'suspended']),
  reason,
})

export type CreatePlanInput = z.infer<typeof createPlanBodySchema>
export type UpdatePlanInput = z.infer<typeof updatePlanBodySchema>
export type CreateTenantInput = z.infer<typeof createTenantBodySchema>
export type UpdateTenantInput = z.infer<typeof updateTenantBodySchema>
export type CreateOwnerInput = z.infer<typeof createOwnerBodySchema>
export type ActivateOwnerInput = z.infer<typeof activateOwnerBodySchema>
export type CreateSubscriptionInput = z.infer<typeof createSubscriptionBodySchema>
export type ChangeTenantStatusInput = z.infer<typeof changeTenantStatusBodySchema>
export type SetOwnerClinicianInput = z.infer<typeof setOwnerClinicianBodySchema>
export type ChangeSubscriptionStatusInput = z.infer<typeof changeSubscriptionStatusBodySchema>
export type ChangeUserStatusInput = z.infer<typeof changeUserStatusBodySchema>
