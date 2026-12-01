import type { z } from 'zod'
import { AppError, zodFieldErrors } from '../lib/errors.js'

export function parseOrThrow<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new AppError({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'الطلب غير صالح.',
      fieldErrors: zodFieldErrors(result.error),
    })
  }
  return result.data
}
