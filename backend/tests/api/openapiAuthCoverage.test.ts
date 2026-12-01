import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

type SecurityRequirement = Record<string, string[]>
type Operation = {
  security?: SecurityRequirement[]
}
type PathItem = Record<string, Operation>
type OpenApiDocument = {
  paths: Record<string, PathItem>
}

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete'])
const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete'])

// Intentionally unauthenticated operations. Each is covered by a separate
// control: liveness/readiness disclosure rules, CSRF issuance, credential or
// one-time-token verification, or adapter webhook signature verification.
const INTENTIONALLY_PUBLIC = [
  'GET /auth/csrf',
  'GET /health',
  'GET /openapi.json',
  'GET /ready',
  'POST /auth/login',
  'POST /auth/logout',
  'POST /auth/mfa/verify',
  'POST /payments/webhooks/{providerCode}',
  'POST /platform/owners/activate',
  'POST /portal/auth/otp/request',
  'POST /portal/auth/otp/verify',
  'POST /tenant/staff/invitations/activate',
] as const

const document = JSON.parse(
  readFileSync(new URL('../../docs/openapi.json', import.meta.url), 'utf8'),
) as OpenApiDocument

const operations = Object.entries(document.paths).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(([method]) => HTTP_METHODS.has(method))
    .map(([method, operation]) => ({
      key: `${method.toUpperCase()} ${path}`,
      operation,
    })),
)

describe('OpenAPI authentication coverage', () => {
  it('declares the complete 138-operation contract', () => {
    expect(operations).toHaveLength(138)
  })

  it('declares session security on every operation except the explicit public set', () => {
    const unprotected = operations
      .filter(({ operation }) => !operation.security?.length)
      .map(({ key }) => key)
      .sort()
    expect(unprotected).toEqual([...INTENTIONALLY_PUBLIC].sort())

    for (const { key, operation } of operations) {
      if (INTENTIONALLY_PUBLIC.includes(key as (typeof INTENTIONALLY_PUBLIC)[number])) continue
      expect(operation.security?.some((requirement) => 'SessionCookie' in requirement), `${key} has no SessionCookie security`).toBe(true)
    }
  })

  it('declares CSRF security on every protected mutating operation', () => {
    const missing = operations
      .filter(({ key, operation }) => {
        if (!MUTATING_METHODS.has(key.split(' ')[0]?.toLowerCase() ?? '')) return false
        if (INTENTIONALLY_PUBLIC.includes(key as (typeof INTENTIONALLY_PUBLIC)[number])) return false
        return !operation.security?.some((requirement) => 'CsrfToken' in requirement)
      })
      .map(({ key }) => key)
    expect(missing).toEqual([])
  })
})
