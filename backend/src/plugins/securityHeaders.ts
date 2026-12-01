import type { FastifyInstance } from 'fastify'

export type SecurityHeadersOptions = {
  isProduction: boolean
}

/**
 * Baseline response headers for the JSON API. These do not replace the
 * frontend document CSP, which must be configured at the web hosting layer.
 */
export async function registerSecurityHeaders(
  app: FastifyInstance,
  options: SecurityHeadersOptions,
): Promise<void> {
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff')
    reply.header('referrer-policy', 'strict-origin-when-cross-origin')
    reply.header('x-frame-options', 'DENY')
    reply.header('content-security-policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    if (options.isProduction) {
      reply.header('strict-transport-security', 'max-age=63072000; includeSubDomains')
    }
    return payload
  })
}
