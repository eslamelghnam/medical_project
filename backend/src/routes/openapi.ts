import type { FastifyPluginAsync } from 'fastify'
import { buildOpenApiSpec } from '../openapi/spec.js'

export const openApiRoutes: FastifyPluginAsync = async (app) => {
  app.get('/openapi.json', async (_request, reply) => {
    reply.type('application/json; charset=utf-8')
    return buildOpenApiSpec()
  })
}
