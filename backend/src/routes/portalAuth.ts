import type { FastifyInstance } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import { requirePlatformPermission, requirePortalSession, requireTenantPermission } from '../auth/guards.js'
import type { AuthService } from '../auth/service.js'
import { otpRequestBodySchema, otpVerifyBodySchema } from '../schemas/auth.js'
import { parseOrThrow } from '../schemas/validation.js'

export function createPortalRoutes(context: AuthContext, service: AuthService) {
  return async (app: FastifyInstance): Promise<void> => {
    app.post('/portal/auth/otp/request', async (request, reply) => {
      const body = parseOrThrow(otpRequestBodySchema, request.body)
      return service.otpRequest(request, reply, body)
    })

    app.post('/portal/auth/otp/verify', async (request, reply) => {
      const body = parseOrThrow(otpVerifyBodySchema, request.body)
      return service.otpVerify(request, reply, body)
    })

    app.get(
      '/portal/me',
      { preHandler: requirePortalSession(context) },
      async (request) => service.portalMe(request),
    )
  }
}

export function createProtectedRoutes(context: AuthContext, service: AuthService) {
  return async (app: FastifyInstance): Promise<void> => {
    app.get(
      '/platform/context',
      { preHandler: requirePlatformPermission(context, ['platform.audit.view']) },
      async (request) => service.platformContext(request),
    )

    app.get(
      '/tenant/context',
      {
        preHandler: requireTenantPermission(context, [
          'tenant.settings.view',
          'tenant.patients.read',
          'tenant.billing.view',
        ]),
      },
      async (request) => service.tenantContext(request),
    )
  }
}
