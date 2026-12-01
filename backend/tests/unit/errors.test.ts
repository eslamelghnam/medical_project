import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AppError, toProblem, zodFieldErrors } from '../../src/lib/errors.js'

describe('error responses', () => {
  it('maps AppError to a problem document', () => {
    const problem = toProblem(
      new AppError({ status: 400, code: 'VALIDATION_ERROR', message: 'طلب غير صالح' }),
      'req-1',
    )
    expect(problem).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', traceId: 'req-1' })
  })

  it('hides unknown error details', () => {
    const problem = toProblem(new Error('secret database password'), 'req-2')
    expect(problem.code).toBe('INTERNAL_ERROR')
    expect(problem.message).not.toContain('password')
  })

  it('extracts Zod field paths', () => {
    const error = z.object({ tenantId: z.string().uuid() }).safeParse({ tenantId: 'bad' })
    if (error.success) throw new Error('expected validation failure')
    expect(zodFieldErrors(error.error)[0]?.field).toBe('tenantId')
  })
})
