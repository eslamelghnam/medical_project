import type { FastifyInstance } from 'fastify'
import { AppError } from '../lib/errors.js'

export function createRateLimitPlugin(windowMs: number, max: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>()
  let lastPrune = 0

  return async (app: FastifyInstance): Promise<void> => {
    app.addHook('onRequest', async (request, reply) => {
      const now = Date.now()
      const key = `${request.ip}:${request.routeOptions.url ?? request.url}`

      if (now - lastPrune > windowMs) {
        for (const [bucketKey, bucket] of buckets) {
          if (bucket.resetAt <= now) buckets.delete(bucketKey)
        }
        lastPrune = now
      }

      let bucket = buckets.get(key)
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs }
        buckets.set(key, bucket)
      }
      bucket.count += 1

      reply.header('x-ratelimit-limit', String(max))
      reply.header('x-ratelimit-remaining', String(Math.max(0, max - bucket.count)))
      reply.header('x-ratelimit-reset', String(Math.ceil(bucket.resetAt / 1000)))

      if (bucket.count > max) {
        reply.header('retry-after', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))))
        throw new AppError({
          status: 429,
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'تم تجاوز حد الطلبات المسموح. يُرجى المحاولة لاحقاً.',
        })
      }
    })
  }
}
