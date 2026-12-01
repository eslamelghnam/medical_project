import type { FastifyInstance } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import { requirePlatformPermission } from '../auth/guards.js'
import { parseOrThrow } from '../schemas/validation.js'
import {
  activateOwnerBodySchema,
  changeSubscriptionStatusBodySchema,
  changeTenantStatusBodySchema,
  changeUserStatusBodySchema,
  createOwnerBodySchema,
  createPlanBodySchema,
  createSubscriptionBodySchema,
  createTenantBodySchema,
  listQuerySchema,
  setOwnerClinicianBodySchema,
  subscriptionParamsSchema,
  tenantAndSubscriptionParamsSchema,
  updatePlanBodySchema,
  updateTenantBodySchema,
  uuidParamsSchema,
} from '../schemas/platform.js'
import type { PlatformService } from '../services/platform.js'

export function createPlatformRoutes(context: AuthContext, service: PlatformService) {
  const viewTenants = { preHandler: requirePlatformPermission(context, ['platform.tenants.view']) }
  const manageTenants = { preHandler: requirePlatformPermission(context, ['platform.tenants.manage']) }
  const viewPlans = { preHandler: requirePlatformPermission(context, ['platform.plans.view']) }
  const managePlans = { preHandler: requirePlatformPermission(context, ['platform.plans.manage']) }
  const viewSubscriptions = { preHandler: requirePlatformPermission(context, ['platform.subscriptions.view']) }
  const manageSubscriptions = { preHandler: requirePlatformPermission(context, ['platform.subscriptions.manage']) }
  const viewUsers = { preHandler: requirePlatformPermission(context, ['platform.users.view']) }
  const manageUsers = { preHandler: requirePlatformPermission(context, ['platform.users.manage']) }
  const viewAudit = { preHandler: requirePlatformPermission(context, ['platform.audit.view']) }

  return async (app: FastifyInstance): Promise<void> => {
    app.get('/platform/dashboard', viewTenants, async () => service.dashboard())

    app.get('/platform/plans', viewPlans, async (request) =>
      service.listPlans(parseOrThrow(listQuerySchema, request.query)),
    )
    app.post('/platform/plans', managePlans, async (request, reply) => {
      reply.code(201)
      return service.createPlan(request, reply, parseOrThrow(createPlanBodySchema, request.body))
    })
    app.patch('/platform/plans/:id', managePlans, async (request, reply) => {
      const { id } = parseOrThrow(uuidParamsSchema, request.params)
      return service.updatePlan(request, reply, id, parseOrThrow(updatePlanBodySchema, request.body))
    })

    app.get('/platform/tenants', viewTenants, async (request) =>
      service.listTenants(parseOrThrow(listQuerySchema, request.query)),
    )
    app.post('/platform/tenants', manageTenants, async (request, reply) => {
      reply.code(201)
      return service.createTenant(request, reply, parseOrThrow(createTenantBodySchema, request.body))
    })
    app.get('/platform/tenants/:tenantId', viewTenants, async (request) => {
      const { tenantId } = parseOrThrow(tenantAndSubscriptionParamsSchema, request.params)
      return service.getTenant(tenantId)
    })
    app.patch('/platform/tenants/:tenantId', manageTenants, async (request, reply) => {
      const { tenantId } = parseOrThrow(tenantAndSubscriptionParamsSchema, request.params)
      return service.updateTenant(request, reply, tenantId, parseOrThrow(updateTenantBodySchema, request.body))
    })
    app.post('/platform/tenants/:tenantId/status', manageTenants, async (request, reply) => {
      const { tenantId } = parseOrThrow(tenantAndSubscriptionParamsSchema, request.params)
      return service.changeTenantStatus(
        request,
        reply,
        tenantId,
        parseOrThrow(changeTenantStatusBodySchema, request.body),
      )
    })
    app.post('/platform/tenants/:tenantId/owner-clinician', manageTenants, async (request, reply) => {
      const { tenantId } = parseOrThrow(tenantAndSubscriptionParamsSchema, request.params)
      return service.setOwnerClinician(
        request,
        reply,
        tenantId,
        parseOrThrow(setOwnerClinicianBodySchema, request.body),
      )
    })

    app.post('/platform/owners', manageTenants, async (request, reply) => {
      reply.code(201)
      return service.provisionOwner(request, reply, parseOrThrow(createOwnerBodySchema, request.body))
    })
    app.post('/platform/owners/activate', async (request, reply) =>
      service.activateOwner(request, reply, parseOrThrow(activateOwnerBodySchema, request.body)),
    )

    app.get('/platform/subscriptions', viewSubscriptions, async (request) =>
      service.listSubscriptions(parseOrThrow(listQuerySchema, request.query)),
    )
    app.get('/platform/tenants/:tenantId/subscriptions', viewSubscriptions, async (request) => {
      const { tenantId } = parseOrThrow(tenantAndSubscriptionParamsSchema, request.params)
      return service.listSubscriptions(parseOrThrow(listQuerySchema, request.query), tenantId)
    })
    app.get('/platform/tenants/:tenantId/subscriptions/history', viewSubscriptions, async (request) => {
      const { tenantId } = parseOrThrow(tenantAndSubscriptionParamsSchema, request.params)
      return service.tenantSubscriptionHistory(tenantId)
    })
    app.post('/platform/tenants/:tenantId/subscriptions', manageSubscriptions, async (request, reply) => {
      reply.code(201)
      return service.createSubscription(
        request,
        reply,
        parseOrThrow(createSubscriptionBodySchema, request.body),
      )
    })
    app.post('/platform/subscriptions/:subscriptionId/status', manageSubscriptions, async (request, reply) => {
      const { subscriptionId } = parseOrThrow(subscriptionParamsSchema, request.params)
      return service.changeSubscriptionStatus(
        request,
        reply,
        subscriptionId,
        parseOrThrow(changeSubscriptionStatusBodySchema, request.body),
      )
    })
    app.get('/platform/subscriptions/:subscriptionId/history', viewSubscriptions, async (request) => {
      const { subscriptionId } = parseOrThrow(subscriptionParamsSchema, request.params)
      return service.subscriptionHistory(subscriptionId)
    })

    app.get('/platform/users', viewUsers, async (request) =>
      service.listUsers(parseOrThrow(listQuerySchema, request.query)),
    )
    app.get('/platform/users/:id', viewUsers, async (request) => {
      const { id } = parseOrThrow(uuidParamsSchema, request.params)
      return service.getUser(id)
    })
    app.post('/platform/users/:id/status', manageUsers, async (request, reply) => {
      const { id } = parseOrThrow(uuidParamsSchema, request.params)
      return service.changeUserStatus(request, reply, id, parseOrThrow(changeUserStatusBodySchema, request.body))
    })

    app.get('/platform/audit', viewAudit, async (request) =>
      service.audit(parseOrThrow(listQuerySchema, request.query)),
    )
  }
}
