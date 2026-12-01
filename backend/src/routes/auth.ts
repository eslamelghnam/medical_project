import type { FastifyInstance } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import { requireAuth } from '../auth/guards.js'
import type { AuthService } from '../auth/service.js'
import {
  loginBodySchema,
  mfaVerifyBodySchema,
  sessionIdParamsSchema,
  tenantSelectBodySchema,
  totpActivateBodySchema,
} from '../schemas/auth.js'
import { parseOrThrow } from '../schemas/validation.js'

export function createAuthRoutes(context: AuthContext, service: AuthService) {
  const authenticated = { preHandler: requireAuth(context) }

  return async (app: FastifyInstance): Promise<void> => {
    app.get('/auth/csrf', async (_request, reply) => service.createCsrf(reply))

    app.post('/auth/login', async (request, reply) => {
      const body = parseOrThrow(loginBodySchema, request.body)
      return service.login(request, reply, body)
    })

    app.post('/auth/mfa/verify', async (request, reply) => {
      const body = parseOrThrow(mfaVerifyBodySchema, request.body)
      return service.verifyMfa(request, reply, body)
    })

    app.post('/auth/mfa/totp/enroll', authenticated, async (request) => service.enrollTotp(request))

    app.post('/auth/mfa/totp/activate', authenticated, async (request, reply) => {
      const body = parseOrThrow(totpActivateBodySchema, request.body)
      return service.activateTotp(request, reply, body)
    })

    app.post('/auth/mfa/recovery-codes', authenticated, async (request, reply) => service.recoveryCodes(request, reply))

    app.post('/auth/logout', async (request, reply) => service.logout(request, reply))

    app.post('/auth/logout-all', authenticated, async (request, reply) => service.logoutAll(request, reply))

    app.get('/auth/me', authenticated, async (request) => service.me(request))

    app.get('/auth/me/tenants', authenticated, async (request) => service.tenants(request))

    app.get('/auth/me/permissions', authenticated, async (request) => service.permissions(request))

    app.post('/auth/tenant', authenticated, async (request, reply) => {
      const body = parseOrThrow(tenantSelectBodySchema, request.body ?? {})
      return service.selectTenant(request, reply, body)
    })

    app.get('/auth/sessions', authenticated, async (request) => service.sessions(request))

    app.delete('/auth/sessions/:sessionId', authenticated, async (request, reply) => {
      const params = parseOrThrow(sessionIdParamsSchema, request.params)
      return service.revokeSession(request, reply, params.sessionId)
    })
  }
}
