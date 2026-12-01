import type { FastifyInstance } from 'fastify'
import { AppError, toProblem } from '../lib/errors.js'

export async function registerErrorHandler(app: FastifyInstance): Promise<void> {
  app.setErrorHandler((error, request, reply) => {
    const statusCode = (error as { statusCode?: number }).statusCode

    if (error instanceof AppError) {
      const problem = toProblem(error, request.requestId ?? 'unknown')
      reply.code(error.status).type('application/problem+json').send(problem)
      return
    }

    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
      const safeError = new AppError({
        status: statusCode,
        code: statusCode === 404 ? 'NOT_FOUND' : 'REQUEST_ERROR',
        message: statusCode === 404 ? 'المورد غير موجود.' : 'تعذر معالجة الطلب.',
      })
      reply
        .code(statusCode)
        .type('application/problem+json')
        .send(toProblem(safeError, request.requestId ?? 'unknown'))
      return
    }

    // Never log the raw error object: library/driver messages can contain SQL
    // parameters, file paths, provider payloads or other PHI/secrets.
    const safeError = error as { code?: unknown; name?: string }
    request.log.error(
      {
        requestId: request.requestId,
        errorName: typeof safeError.name === 'string' ? safeError.name : 'Error',
        errorCode: typeof safeError.code === 'string' ? safeError.code : null,
        statusCode: statusCode ?? 500,
      },
      'unhandled_request_error',
    )
    reply
      .code(500)
      .type('application/problem+json')
      .send(toProblem(error, request.requestId ?? 'unknown'))
  })
}
