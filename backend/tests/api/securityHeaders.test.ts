import { afterEach, describe, expect, it } from 'vitest'
import Fastify, { type FastifyInstance } from 'fastify'
import { buildApp } from '../../src/app.js'
import { registerSecurityHeaders } from '../../src/plugins/securityHeaders.js'
import { testEnv } from '../config.js'

const apps: FastifyInstance[] = []

afterEach(async () => {
  while (apps.length) await apps.pop()?.close()
})

describe('API security headers', () => {
  it('adds baseline headers to normal responses in every environment', async () => {
    const app = await buildApp({
      config: testEnv(),
      checkDependencies: async () => ({ database: 'ok' as const }),
    })
    apps.push(app)

    const response = await app.inject({ method: 'GET', url: '/api/v1/health' })
    expect(response.statusCode).toBe(200)
    expect(response.headers['x-content-type-options']).toBe('nosniff')
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(response.headers['x-frame-options']).toBe('DENY')
    expect(response.headers['content-security-policy']).toContain("default-src 'none'")
    expect(response.headers['strict-transport-security']).toBeUndefined()
  })

  it('adds HSTS only when explicitly configured for production', async () => {
    const app = Fastify()
    apps.push(app)
    await registerSecurityHeaders(app, { isProduction: true })
    app.get('/fixture', async () => ({ ok: true }))

    const response = await app.inject({ method: 'GET', url: '/fixture' })
    expect(response.headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains')
  })
})
