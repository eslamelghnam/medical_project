import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../src/app.js'
import { testEnv } from '../config.js'

const apps: FastifyInstance[] = []

async function makeApp(deps = { database: 'ok' as 'ok' | 'unavailable' }, max = 120) {
  const app = await buildApp({
    config: testEnv({ RATE_LIMIT_MAX: max }),
    checkDependencies: async () => ({ database: deps.database }),
  })
  apps.push(app)
  return app
}

afterEach(async () => {
  while (apps.length) await apps.pop()?.close()
})

describe('GET /api/v1/health', () => {
  it('returns liveness without dependency details', async () => {
    const app = await makeApp({ database: 'unavailable' })
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('ok')
    expect(body.service).toBe('eyadaty-api')
    expect(body).not.toHaveProperty('database')
    expect(response.headers['x-request-id']).toBeTruthy()
  })
})

describe('GET /api/v1/ready', () => {
  it('returns 200 when database is ok', async () => {
    const app = await makeApp()
    const response = await app.inject({ method: 'GET', url: '/api/v1/ready' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ready', dependencies: { database: 'ok' } })
  })

  it('returns 503 and safe status when database is unavailable', async () => {
    const app = await makeApp({ database: 'unavailable' })
    const response = await app.inject({ method: 'GET', url: '/api/v1/ready' })
    expect(response.statusCode).toBe(503)
    expect(response.json()).toMatchObject({ status: 'degraded', dependencies: { database: 'unavailable' } })
    expect(JSON.stringify(response.json())).not.toMatch(/password|connection|host/i)
  })
})

describe('request foundation', () => {
  it('validates X-Tenant-Id as a UUID hint', async () => {
    const app = await makeApp()
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { 'x-tenant-id': 'not-a-uuid' },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ code: 'INVALID_TENANT_HINT', fieldErrors: [{ field: '(root)' }] })
  })

  it('returns problem+json for unknown routes', async () => {
    const app = await makeApp()
    const response = await app.inject({ method: 'GET', url: '/api/v1/missing' })
    expect(response.statusCode).toBe(404)
    expect(response.headers['content-type']).toContain('application/problem+json')
  })

  it('enforces the configured rate limit', async () => {
    const app = await makeApp({ database: 'ok' }, 1)
    const first = await app.inject({ method: 'GET', url: '/api/v1/health' })
    const second = await app.inject({ method: 'GET', url: '/api/v1/health' })
    expect(first.statusCode).toBe(200)
    expect(second.statusCode).toBe(429)
    expect(second.json()).toMatchObject({ code: 'RATE_LIMIT_EXCEEDED' })
  })

  it('serves an OpenAPI 3.1 document', async () => {
    const app = await makeApp()
    const response = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ openapi: '3.1.0', info: { version: 'v1' } })
  })
})
