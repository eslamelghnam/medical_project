import type { FastifyInstance } from 'fastify'
import { AppError } from '../lib/errors.js'
import { parseCookies } from '../lib/cookies.js'
import { safeEqual, verifyCsrfToken } from '../lib/crypto.js'
import { CSRF_COOKIE_NAME, type AuthContext } from './context.js'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function createCsrfPlugin(context: AuthContext, allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins)

  return async (app: FastifyInstance): Promise<void> => {
    app.addHook('onRequest', async (request) => {
      if (!MUTATING_METHODS.has(request.method)) return

      // Provider webhooks are server-to-server and carry no browser session or
      // CSRF cookie. They are authenticated by the provider adapter's signature
      // verification instead; no other route is exempted.
      if (request.url.split('?')[0].startsWith('/api/v1/payments/webhooks/')) return

      const origin = request.headers.origin
      if (typeof origin === 'string' && !allowed.has(origin)) {
        throw new AppError({
          status: 403,
          code: 'CSRF_ORIGIN_INVALID',
          message: 'Origin غير مسموح له بتعديل البيانات.',
        })
      }

      const headerToken = request.headers['x-csrf-token']
      const cookieToken = parseCookies(request.headers.cookie)[CSRF_COOKIE_NAME]
      if (
        typeof headerToken !== 'string' ||
        !cookieToken ||
        !verifyCsrfToken(headerToken, context.config.SESSION_PEPPER) ||
        !safeEqual(headerToken, cookieToken)
      ) {
        throw new AppError({
          status: 403,
          code: 'CSRF_INVALID',
          message: 'تعذر التحقق من رمز حماية الطلب. يرجى تحديث الصفحة والمحاولة مجدداً.',
        })
      }
    })
  }
}
