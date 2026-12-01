import 'fastify'
import type { AuthenticatedUser } from '../auth/context.js'

declare module 'fastify' {
  interface FastifyRequest {
    requestId: string
    tenantIdHint?: string
    auth?: AuthenticatedUser
  }
}
