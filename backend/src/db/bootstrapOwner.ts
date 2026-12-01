import type { Pool } from 'pg'
import { hmacHex } from '../lib/crypto.js'
import { hashPassword, passwordPolicy } from '../lib/password.js'
import type { Env } from '../config/env.js'

/**
 * One-time Platform Owner creation. Never callable through the public API.
 * The password must be supplied by the operator (secure prompt) and is never logged.
 */
export class BootstrapError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BootstrapError'
  }
}

export type BootstrapOwnerInput = {
  fullName: string
  identifier: string
  password: string
  reason: string
}

export type BootstrapOwnerResult = {
  userId: string
  platformAdminId: string
}

export async function bootstrapPlatformOwner(
  pool: Pool,
  config: Env,
  input: BootstrapOwnerInput,
): Promise<BootstrapOwnerResult> {
  const reason = input.reason.trim()
  if (reason.length < 8) throw new BootstrapError('A non-empty bootstrap reason is required (at least 8 characters).')

  const fullName = input.fullName.trim()
  if (fullName.length < 3 || fullName.length > 200) throw new BootstrapError('Full name must be 3-200 characters.')

  const parsedPassword = passwordPolicy.safeParse(input.password)
  if (!parsedPassword.success) throw new BootstrapError('Password does not satisfy the password policy.')

  const identifier = input.identifier.trim().toLowerCase()
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const phonePattern = /^\+9665\d{8}$/
  if (!emailPattern.test(identifier) && !phonePattern.test(identifier)) {
    throw new BootstrapError('Identifier must be a valid email or +9665XXXXXXXX phone number.')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const existingAdmins = await client.query<{ total: string }>('SELECT count(*)::text AS total FROM platform_admins')
    if (Number(existingAdmins.rows[0]?.total ?? 0) > 0) {
      throw new BootstrapError('A Platform Owner already exists. Bootstrap is one-time only.')
    }

    const existingUser = await client.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM users
       WHERE lower(primary_email) = $1 OR primary_phone_e164 = $1`,
      [identifier],
    )
    if (Number(existingUser.rows[0]?.total ?? 0) > 0) {
      throw new BootstrapError('The identifier already belongs to an existing user. Refusing to elevate an existing account.')
    }

    const providerKey = hmacHex(config.SESSION_PEPPER, `identity:${identifier}`)
    const passwordHash = await hashPassword(parsedPassword.data, config)

    const userResult = await client.query<{ userId: string }>(
      `INSERT INTO users (full_name, primary_email, primary_phone_e164, status)
       VALUES ($1, $2, $3, 'active') RETURNING user_id::text AS "userId"`,
      [fullName, emailPattern.test(identifier) ? identifier : null, phonePattern.test(identifier) ? identifier : null],
    )
    const userId = userResult.rows[0]!.userId

    await client.query(
      `INSERT INTO identities (user_id, provider, provider_key, password_hash)
       VALUES ($1, 'password', $2, $3)`,
      [userId, providerKey, passwordHash],
    )

    const adminResult = await client.query<{ platformAdminId: string }>(
      `INSERT INTO platform_admins (user_id, role_name, status, grant_reason, mfa_required)
       VALUES ($1, 'platform_owner', 'active', $2, true)
       RETURNING platform_admin_id::text AS "platformAdminId"`,
      [userId, reason],
    )
    const platformAdminId = adminResult.rows[0]!.platformAdminId

    await client.query(
      `INSERT INTO platform_audit_logs (admin_id, action, target_type, target_id, reason, after_json)
       VALUES ($1, 'platform_owner_bootstrap', 'platform_admin', $2, $3, $4::jsonb)`,
      [platformAdminId, platformAdminId, reason, JSON.stringify({ userId, platformAdminId, mfaRequired: true })],
    )

    await client.query('COMMIT')
    return { userId, platformAdminId }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}
