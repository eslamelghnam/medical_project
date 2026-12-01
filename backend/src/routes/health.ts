import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { healthResponseSchema } from '../schemas/common.js'

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/health',
    {
      schema: {
        tags: ['system'],
        response: { 200: z.toJSONSchema(healthResponseSchema) },
      },
    },
    async (request) => ({
      status: 'ok' as const,
      service: 'eyadaty-api' as const,
      version: 'v1' as const,
      requestId: request.requestId,
      uptimeSeconds: Number(process.uptime().toFixed(3)),
    }),
  )
}
