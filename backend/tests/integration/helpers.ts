import type { FastifyInstance } from 'fastify'

type InjectResponse = Awaited<ReturnType<FastifyInstance['inject']>>
import { buildApp } from '../../src/app.js'
import { createAuthContext } from '../../src/auth/context.js'
import { hmacHex, tokenHash } from '../../src/lib/crypto.js'
import { hashPassword } from '../../src/lib/password.js'
import { checkDatabaseDependencies, type Pools } from '../../src/db/client.js'
import { testEnv } from '../config.js'

export class CookieJar {
  private readonly values = new Map<string, string>()

  capture(response: InjectResponse): void {
    const raw = response.headers['set-cookie']
    const cookies = Array.isArray(raw) ? raw : raw ? [raw] : []
    for (const cookie of cookies) {
      const [pair] = cookie.split(';')
      if (!pair) continue
      const separator = pair.indexOf('=')
      if (separator <= 0) continue
      const name = pair.slice(0, separator)
      const value = pair.slice(separator + 1)
      if (value === '') this.values.delete(name)
      else this.values.set(name, decodeURIComponent(value))
    }
  }

  get(name: string): string | undefined {
    return this.values.get(name)
  }

  header(): string {
    return [...this.values.entries()].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ')
  }
}

export async function buildTestApp(pools: Pools, overrides: Record<string, unknown> = {}): Promise<FastifyInstance> {
  const config = testEnv(overrides)
  return buildApp({
    config,
    checkDependencies: () => checkDatabaseDependencies(pools),
    authContext: createAuthContext(config, pools),
  })
}

export async function csrfToken(app: FastifyInstance, jar: CookieJar): Promise<string> {
  const response = await app.inject({ method: 'GET', url: '/api/v1/auth/csrf' })
  jar.capture(response)
  const token = jar.get('eyadaty_csrf')
  if (!token) throw new Error('CSRF cookie was not issued')
  return token
}

export async function postJson(
  app: FastifyInstance,
  jar: CookieJar,
  url: string,
  body: unknown,
): Promise<InjectResponse> {
  const token = await csrfToken(app, jar)
  const response = await app.inject({
    method: 'POST',
    url,
    headers: {
      cookie: jar.header(),
      origin: 'http://127.0.0.1:5173',
      'x-csrf-token': token,
      'content-type': 'application/json',
      'user-agent': 'synthetic-test-agent',
    },
    payload: JSON.stringify(body),
  })
  jar.capture(response)
  return response
}

export async function patchJson(
  app: FastifyInstance,
  jar: CookieJar,
  url: string,
  body: unknown,
): Promise<InjectResponse> {
  const token = await csrfToken(app, jar)
  const response = await app.inject({
    method: 'PATCH',
    url,
    headers: {
      cookie: jar.header(),
      origin: 'http://127.0.0.1:5173',
      'x-csrf-token': token,
      'content-type': 'application/json',
      'user-agent': 'synthetic-test-agent',
    },
    payload: JSON.stringify(body),
  })
  jar.capture(response)
  return response
}

export async function deleteJson(app: FastifyInstance, jar: CookieJar, url: string): Promise<InjectResponse> {
  const token = await csrfToken(app, jar)
  const response = await app.inject({
    method: 'DELETE',
    url,
    headers: {
      cookie: jar.header(),
      origin: 'http://127.0.0.1:5173',
      'x-csrf-token': token,
      'user-agent': 'synthetic-test-agent',
    },
  })
  jar.capture(response)
  return response
}

export async function getJson(app: FastifyInstance, jar: CookieJar, url: string): Promise<InjectResponse> {
  const response = await app.inject({
    method: 'GET',
    url,
    headers: { cookie: jar.header(), 'user-agent': 'synthetic-test-agent' },
  })
  jar.capture(response)
  return response
}

export async function setSessionTimestamps(
  pools: Pools,
  jar: CookieJar,
  input: { createdAt?: Date; mfaVerifiedAt?: Date | null },
): Promise<void> {
  const token = jar.get('eyadaty_session')
  if (!token) throw new Error('Session cookie was not issued')
  await pools.platform.query(
    `UPDATE sessions SET
       created_at = CASE WHEN $2::boolean THEN $3::timestamptz ELSE created_at END,
       mfa_verified_at = CASE WHEN $4::boolean THEN $5::timestamptz ELSE mfa_verified_at END
     WHERE token_hash = $1`,
    [
      tokenHash(token, testEnv().SESSION_PEPPER),
      input.createdAt !== undefined,
      input.createdAt ?? null,
      input.mfaVerifiedAt !== undefined,
      input.mfaVerifiedAt ?? null,
    ],
  )
}

export async function createPasswordUser(
  pools: Pools,
  input: { identifier: string; password: string; fullName: string; roleName?: string; tenantId?: string },
): Promise<{ userId: string; identityId: string; membershipId: string | null }> {
  const config = testEnv()
  const userResult = await pools.migration.query<{ userId: string }>(
    `INSERT INTO users (full_name, primary_email, status) VALUES ($1, $2, 'active')
     RETURNING user_id::text AS "userId"`,
    [input.fullName, input.identifier],
  )
  const userId = userResult.rows[0]!.userId
  const identityResult = await pools.migration.query<{ identityId: string }>(
    `INSERT INTO identities (user_id, provider, provider_key, password_hash)
     VALUES ($1, 'password', $2, $3) RETURNING identity_id::text AS "identityId"`,
    [userId, hmacHex(config.SESSION_PEPPER, `identity:${input.identifier}`), await hashPassword(input.password, config)],
  )

  let membershipId: string | null = null
  if (input.roleName && input.tenantId) {
    const roleResult = await pools.migration.query<{ roleId: string }>(
      "SELECT role_id::text AS \"roleId\" FROM roles WHERE scope = 'tenant' AND name = $1",
      [input.roleName],
    )
    const membershipResult = await pools.migration.query<{ membershipId: string }>(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status)
       VALUES ($1, $2, $3, 'active') RETURNING membership_id::text AS "membershipId"`,
      [input.tenantId, userId, roleResult.rows[0]!.roleId],
    )
    membershipId = membershipResult.rows[0]!.membershipId
  }

  return { userId, identityId: identityResult.rows[0]!.identityId, membershipId }
}

export async function createTenant(pools: Pools, slug: string): Promise<string> {
  const result = await pools.migration.query<{ tenantId: string }>(
    `INSERT INTO tenants (display_name, slug, status) VALUES ($1, $2, 'active')
     ON CONFLICT (slug) DO UPDATE SET display_name = EXCLUDED.display_name
     RETURNING tenant_id::text AS "tenantId"`,
    [`Synthetic ${slug}`, slug],
  )
  return result.rows[0]!.tenantId
}

export async function recoverOtpCode(codeHash: string, pepper: string): Promise<string> {
  for (let candidate = 0; candidate < 1_000_000; candidate += 1) {
    const code = String(candidate).padStart(6, '0')
    if (hmacHex(pepper, code) === codeHash) return code
  }
  throw new Error('Unable to recover synthetic OTP code')
}
