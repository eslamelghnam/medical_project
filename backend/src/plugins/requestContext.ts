import type { FastifyInstance } from 'fastify'
import { AppError, zodFieldErrors } from '../lib/errors.js'
import { newRequestId } from '../db/client.js'
import { requestIdHeaderSchema, tenantIdHeaderSchema } from '../schemas/common.js'

export async function registerRequestContext(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (request, reply) => {
    const rawRequestId = request.headers['x-request-id']
    let requestId = newRequestId()

    if (rawRequestId !== undefined) {
      if (typeof rawRequestId !== 'string') {
        throw new AppError({ status: 400, code: 'INVALID_REQUEST_ID', message: 'معرّف الطلب غير صالح.' })
      }
      const parsedRequestId = requestIdHeaderSchema.safeParse(rawRequestId)
      if (!parsedRequestId.success) {
        throw new AppError({
          status: 400,
          code: 'INVALID_REQUEST_ID',
          message: 'معرّف الطلب غير صالح.',
          fieldErrors: zodFieldErrors(parsedRequestId.error),
        })
      }
      requestId = parsedRequestId.data
    }

    request.requestId = requestId
    reply.header('x-request-id', requestId)

    const rawTenantId = request.headers['x-tenant-id']
    if (rawTenantId !== undefined) {
      if (typeof rawTenantId !== 'string') {
        throw new AppError({ status: 400, code: 'INVALID_TENANT_HINT', message: 'تلميح معرّف العيادة غير صالح.' })
      }
      const parsedTenantId = tenantIdHeaderSchema.safeParse(rawTenantId)
      if (!parsedTenantId.success) {
        throw new AppError({
          status: 400,
          code: 'INVALID_TENANT_HINT',
          message: 'تلميح معرّف العيادة غير صالح.',
          fieldErrors: zodFieldErrors(parsedTenantId.error),
        })
      }
      request.tenantIdHint = parsedTenantId.data
    }
  })
}
