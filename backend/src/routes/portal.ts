import type { FastifyInstance } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import { requirePortalSession } from '../auth/guards.js'
import { parseOrThrow } from '../schemas/validation.js'
import { portalMessageBodySchema, portalPatientParamsSchema } from '../schemas/portal.js'
import type { PortalService } from '../services/portal.js'

export function createPortalRoutes(context: AuthContext, service: PortalService) {
  const portal = { preHandler: requirePortalSession(context) }

  return async (app: FastifyInstance): Promise<void> => {
    app.get('/portal/patients/:patientId/summary', portal, async (request) => {
      const { patientId } = parseOrThrow(portalPatientParamsSchema, request.params)
      return service.summary(request, patientId)
    })
    app.get('/portal/patients/:patientId/instructions', portal, async (request) => {
      const { patientId } = parseOrThrow(portalPatientParamsSchema, request.params)
      return service.instructions(request, patientId)
    })
    app.get('/portal/patients/:patientId/prescriptions', portal, async (request) => {
      const { patientId } = parseOrThrow(portalPatientParamsSchema, request.params)
      return service.prescriptions(request, patientId)
    })
    app.get('/portal/patients/:patientId/labs', portal, async (request) => {
      const { patientId } = parseOrThrow(portalPatientParamsSchema, request.params)
      return service.labs(request, patientId)
    })
    app.get('/portal/patients/:patientId/messages', portal, async (request) => {
      const { patientId } = parseOrThrow(portalPatientParamsSchema, request.params)
      return service.messages(request, patientId)
    })
    app.post('/portal/patients/:patientId/messages', portal, async (request, reply) => {
      const { patientId } = parseOrThrow(portalPatientParamsSchema, request.params)
      reply.code(201)
      return service.sendMessage(request, patientId, parseOrThrow(portalMessageBodySchema, request.body))
    })
    app.get('/portal/patients/:patientId/billing', portal, async (request) => {
      const { patientId } = parseOrThrow(portalPatientParamsSchema, request.params)
      return service.billing(request, patientId)
    })
  }
}
