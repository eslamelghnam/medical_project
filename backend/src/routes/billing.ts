import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { AuthenticatedUser, AuthContext } from '../auth/context.js'
import {
  requirePlatformOrTenantPermission,
  requirePlatformPermission,
} from '../auth/guards.js'
import { AppError } from '../lib/errors.js'
import {
  billingListQuerySchema,
  checkoutBodySchema,
  createInvoiceBodySchema,
  invoiceParamsSchema,
  refundBodySchema,
  revenueQuerySchema,
  subscriptionParamsSchema,
  transitionSubscriptionBodySchema,
  webhookParamsSchema,
} from '../schemas/billing.js'
import { parseOrThrow } from '../schemas/validation.js'
import type { BillingService } from '../services/billing.js'

function actor(request: FastifyRequest): AuthenticatedUser {
  if (!request.auth) {
    throw new AppError({ status: 401, code: 'AUTHENTICATION_REQUIRED', message: 'يرجى تسجيل الدخول أولاً.' })
  }
  return request.auth
}

export function createBillingRoutes(context: AuthContext, service: BillingService) {
  const ownerView = { preHandler: requirePlatformPermission(context, ['platform.invoices.view', 'platform.payments.view']) }
  const ownerManage = {
    preHandler: requirePlatformPermission(context, ['platform.invoices.manage', 'platform.payments.manage']),
  }
  const subscriptionManage = {
    preHandler: requirePlatformPermission(context, ['platform.subscriptions.manage']),
  }
  const sharedView = {
    preHandler: requirePlatformOrTenantPermission(
      context,
      ['platform.invoices.view', 'platform.payments.view'],
      ['tenant.invoices.view', 'tenant.billing.view'],
    ),
  }
  const sharedManage = {
    preHandler: requirePlatformOrTenantPermission(
      context,
      ['platform.invoices.manage', 'platform.payments.manage'],
      ['tenant.invoices.manage', 'tenant.billing.manage'],
    ),
  }

  return async (app: FastifyInstance): Promise<void> => {
    app.get('/billing/summary', sharedView, async (request) => service.getSummary(actor(request)))

    app.get('/billing/invoices', sharedView, async (request) =>
      service.listInvoices(actor(request), parseOrThrow(billingListQuerySchema, request.query)),
    )
    app.get('/billing/invoices/:invoiceId', sharedView, async (request) => {
      const { invoiceId } = parseOrThrow(invoiceParamsSchema, request.params)
      return service.getInvoice(actor(request), invoiceId)
    })
    app.post('/billing/invoices', ownerManage, async (request, reply) => {
      reply.code(201)
      return service.createInvoice(actor(request), parseOrThrow(createInvoiceBodySchema, request.body))
    })
    app.post('/billing/invoices/:invoiceId/checkout', sharedManage, async (request) => {
      const { invoiceId } = parseOrThrow(invoiceParamsSchema, request.params)
      return service.checkout(actor(request), invoiceId, parseOrThrow(checkoutBodySchema, request.body))
    })

    app.post('/billing/subscriptions/expire', subscriptionManage, async (request) =>
      service.expireSubscriptions(actor(request)),
    )
    app.post('/billing/subscriptions/generate-renewals', subscriptionManage, async (request) =>
      service.generateRenewalInvoices(actor(request)),
    )
    app.post('/billing/subscriptions/:subscriptionId/transition', subscriptionManage, async (request) => {
      const { subscriptionId } = parseOrThrow(subscriptionParamsSchema, request.params)
      return service.transitionSubscription(
        actor(request),
        subscriptionId,
        parseOrThrow(transitionSubscriptionBodySchema, request.body),
      )
    })
    app.post('/billing/notifications/process', subscriptionManage, async (request) =>
      service.processNotifications(actor(request)),
    )

    app.post('/billing/refunds', ownerManage, async (request) =>
      service.requestRefund(actor(request), parseOrThrow(refundBodySchema, request.body)),
    )
    app.get('/billing/revenue', ownerView, async (request) =>
      service.getRevenue(actor(request), parseOrThrow(revenueQuerySchema, request.query)),
    )
  }
}

/**
 * Webhook routes live in an encapsulated Fastify scope with a raw-body parser.
 * They have no browser session or CSRF token; authenticity comes only from the
 * adapter's signature verification. Raw bytes are never logged or persisted.
 */
export function createWebhookRoutes(service: BillingService) {
  return async (app: FastifyInstance): Promise<void> => {
    app.post('/payments/webhooks/:providerCode', async (request, reply) => {
      const { providerCode } = parseOrThrow(webhookParamsSchema, request.params)
      if (!Buffer.isBuffer(request.body)) {
        throw new AppError({
          status: 400,
          code: 'WEBHOOK_BODY_INVALID',
          message: 'جسم الحدث غير صالح.',
        })
      }
      const result = await service.verifyWebhook(providerCode, request.body, request.headers)
      if (result.status === 'ignored') reply.code(400)
      return result
    })
  }
}
