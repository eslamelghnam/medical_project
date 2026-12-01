import type { Writable } from 'node:stream'
import Fastify, { type FastifyInstance } from 'fastify'
import type { Env } from './config/env.js'
import type { DependencyStatus } from './db/client.js'
import { AppError, toProblem } from './lib/errors.js'
import { registerErrorHandler } from './plugins/errorHandler.js'
import { registerSecurityHeaders } from './plugins/securityHeaders.js'
import { createCorsPlugin } from './plugins/cors.js'
import { registerRequestContext } from './plugins/requestContext.js'
import { createRateLimitPlugin } from './plugins/rateLimit.js'
import type { AuthContext } from './auth/context.js'
import { createCsrfPlugin } from './auth/csrf.js'
import { createAuthService } from './auth/service.js'
import { createAuthRoutes } from './routes/auth.js'
import { createPortalRoutes, createProtectedRoutes } from './routes/portalAuth.js'
import { createPortalRoutes as createPortalDataRoutes } from './routes/portal.js'
import { createPlatformRoutes } from './routes/platform.js'
import { createPlatformService } from './services/platform.js'
import { createBillingRoutes, createWebhookRoutes } from './routes/billing.js'
import { createBillingService } from './services/billing.js'
import { createClinicRoutes } from './routes/clinic.js'
import { createClinicService } from './services/clinic.js'
import { createClinicalRoutes } from './routes/clinical.js'
import { createClinicalService } from './services/clinical.js'
import { createPortalService } from './services/portal.js'
import { healthRoutes } from './routes/health.js'
import { createReadyRoutes } from './routes/ready.js'
import { openApiRoutes } from './routes/openapi.js'

export type BuildAppOptions = {
  config: Env
  checkDependencies: () => Promise<DependencyStatus>
  authContext?: AuthContext
  /** Test-only sink for asserting that redacted logs never carry PHI or secrets. */
  loggerStream?: Writable
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options

  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      ...(options.loggerStream ? { stream: options.loggerStream } : {}),
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-csrf-token"]',
        'body.password',
        'body.passwordHash',
        'body.otp',
        'body.code',
        'body.recoveryCode',
        'body.token',
        'body.activationToken',
        'body.secret',
        'body.apiKey',
        'body.clientSecret',
        'body.webhookSecret',
        'body.signature',
        'body.payload',
        'body.rawPayload',
        'body.nationalId',
        'body.nationalIdEncrypted',
        'body.rawBody',
        'body.webhook',
        'req.headers["x-api-key"]',
        'req.headers["x-provider-signature"]',
        'req.headers["x-webhook-signature"]',
        'req.headers["x-webhook-secret"]',
        'req.headers["x-provider-secret"]',
      ],
    },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1_048_576,
  })

  await registerErrorHandler(app)
  await registerSecurityHeaders(app, { isProduction: config.NODE_ENV === 'production' })
  await createCorsPlugin(config.CORS_ORIGIN.split(',').map((value) => value.trim()))(app)
  await registerRequestContext(app)
  await createRateLimitPlugin(config.RATE_LIMIT_WINDOW_MS, config.RATE_LIMIT_MAX)(app)

  if (options.authContext) {
    await createCsrfPlugin(options.authContext, config.CORS_ORIGIN.split(',').map((value) => value.trim()))(app)
  }

  await app.register(healthRoutes, { prefix: '/api/v1' })
  await app.register(createReadyRoutes({ checkDependencies: options.checkDependencies }), {
    prefix: '/api/v1',
  })
  await app.register(openApiRoutes, { prefix: '/api/v1' })

  if (options.authContext) {
    const service = createAuthService(options.authContext)
    await app.register(createAuthRoutes(options.authContext, service), { prefix: '/api/v1' })
    await app.register(createPortalRoutes(options.authContext, service), { prefix: '/api/v1' })
    await app.register(createProtectedRoutes(options.authContext, service), { prefix: '/api/v1' })
    const platformService = createPlatformService(options.authContext)
    await app.register(createPlatformRoutes(options.authContext, platformService), { prefix: '/api/v1' })
    const billingService = createBillingService(options.authContext)
    await app.register(createBillingRoutes(options.authContext, billingService), { prefix: '/api/v1' })
    // Encapsulated raw-body scope: the webhook signature must be verified over
    // the exact bytes received, not a re-serialized JSON object.
    await app.register(async (webhookScope) => {
      webhookScope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => {
        done(null, body)
      })
      await webhookScope.register(createWebhookRoutes(billingService), { prefix: '/api/v1' })
    })
    const clinicService = createClinicService(options.authContext)
    await app.register(createClinicRoutes(options.authContext, clinicService), { prefix: '/api/v1' })
    const clinicalService = createClinicalService(options.authContext)
    await app.register(createClinicalRoutes(options.authContext, clinicalService), { prefix: '/api/v1' })
    const portalService = createPortalService(options.authContext)
    await app.register(createPortalDataRoutes(options.authContext, portalService), { prefix: '/api/v1' })
  }

  app.setNotFoundHandler((request, reply) => {
    const problem = toProblem(
      new AppError({ status: 404, code: 'NOT_FOUND', message: 'المورد غير موجود.' }),
      request.requestId ?? 'unknown',
    )
    reply.code(404).type('application/problem+json').send(problem)
  })

  await app.ready()
  return app
}
