import type { FastifyInstance } from 'fastify'

export function createCorsPlugin(allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins.map((origin) => origin.trim()).filter(Boolean))

  return async (app: FastifyInstance): Promise<void> => {
    app.addHook('onRequest', async (request, reply) => {
      reply.header('vary', 'Origin')
      const origin = request.headers.origin
      if (typeof origin === 'string' && allowed.has(origin)) {
        reply.header('access-control-allow-origin', origin)
        reply.header('access-control-allow-credentials', 'true')
        reply.header('access-control-expose-headers', 'x-csrf-token, x-request-id')
      }

      if (request.method === 'OPTIONS') {
        reply.header('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS')
        reply.header(
          'access-control-allow-headers',
          'content-type, x-request-id, x-tenant-id, x-csrf-token, idempotency-key',
        )
        reply.header('access-control-max-age', '600')
        return reply.code(204).send()
      }

      return undefined
    })
  }
}
