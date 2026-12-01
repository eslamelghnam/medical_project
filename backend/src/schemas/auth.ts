import { z } from 'zod'

export const loginBodySchema = z.strictObject({
  identifier: z.string().trim().min(3, 'Identifier is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
})

export const mfaVerifyBodySchema = z
  .strictObject({
    challengeId: z.string().min(20).max(128).optional(),
    code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits').optional(),
    recoveryCode: z.string().min(8).max(64).optional(),
  })
  .refine((value) => Boolean(value.code) !== Boolean(value.recoveryCode), {
    message: 'Provide exactly one of code or recoveryCode',
  })

export const totpActivateBodySchema = z.strictObject({
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
})

export const tenantSelectBodySchema = z.strictObject({
  tenantId: z.string().uuid('Tenant hint must be a UUID').optional(),
})

export const otpRequestBodySchema = z.strictObject({
  identifier: z.string().trim().min(3).max(254),
})

export const otpVerifyBodySchema = z.strictObject({
  identifier: z.string().trim().min(3).max(254),
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
})

export const sessionIdParamsSchema = z.strictObject({
  sessionId: z.string().uuid('Session id must be a UUID'),
})
