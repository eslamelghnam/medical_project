import { z } from 'zod'

export const tenantIdHeaderSchema = z
  .string()
  .uuid('X-Tenant-Id must be a valid UUID')
  .max(36)

export const requestIdHeaderSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.:-]{8,128}$/, 'X-Request-Id contains unsupported characters')

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('eyadaty-api'),
  version: z.literal('v1'),
  requestId: z.string(),
  uptimeSeconds: z.number().nonnegative(),
})

export const readyResponseSchema = z.object({
  status: z.enum(['ready', 'degraded']),
  dependencies: z.object({
    database: z.enum(['ok', 'unavailable']),
  }),
  requestId: z.string(),
})

export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  message: z.string(),
  traceId: z.string(),
  fieldErrors: z.array(z.object({ field: z.string(), message: z.string() })),
})
