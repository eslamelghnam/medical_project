import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { readyResponseSchema } from '../schemas/common.js'
import type { DependencyStatus } from '../db/client.js'

export type ReadyRouteOptions = {
  checkDependencies: () => Promise<DependencyStatus>
}

export function createReadyRoutes(options: ReadyRouteOptions): FastifyPluginAsync {
  return async (app) => {
    app.get(
      '/ready',
      {
        schema: {
          tags: ['system'],
          response: {
            200: z.toJSONSchema(readyResponseSchema),
            503: z.toJSONSchema(readyResponseSchema),
          },
        },
      },
      async (request, reply) => {
        const dependencies = await options.checkDependencies()
        const status = dependencies.database === 'ok' ? 'ready' : 'degraded'
        const body = { status, dependencies, requestId: request.requestId }
        if (dependencies.database !== 'ok') {
          reply.code(503)
        }
        return body
      },
    )
  }
}
