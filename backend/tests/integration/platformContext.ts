import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'

/** Creates an active synthetic platform admin for direct database fixtures. */
export async function createSyntheticPlatformAdmin(pool: Pool, label: string): Promise<string> {
  const user = await pool.query<{ userId: string }>(
    `INSERT INTO users (full_name, primary_email, status)
     VALUES ($1, $2, 'active')
     RETURNING user_id::text AS "userId"`,
    [`Synthetic ${label}`, `${label}-${randomUUID()}@synthetic.example`],
  )
  const admin = await pool.query<{ adminId: string }>(
    `INSERT INTO platform_admins (user_id, status, grant_reason, role_name, mfa_required)
     VALUES ($1, 'active', $2, 'platform_owner', false)
     RETURNING platform_admin_id::text AS "adminId"`,
    [user.rows[0]!.userId, `Synthetic fixture for ${label}`],
  )
  return admin.rows[0]!.adminId
}

/** Runs work with a transaction-local verified platform admin identity. */
export async function withPlatformAdmin<T>(
  pool: Pool,
  adminId: string,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query("SELECT set_config('app.current_admin_id', $1, true)", [adminId])
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

/** Creates a tenant through the real SECURITY DEFINER path using a synthetic admin. */
export async function createTenantWithSyntheticAdmin(
  pool: Pool,
  options: {
    slug: string
    displayName: string
    timezone?: string
    currency?: string
    country?: string
    reason: string
  },
): Promise<string> {
  const adminId = await createSyntheticPlatformAdmin(pool, `tenant-${options.slug}`)
  return withPlatformAdmin(pool, adminId, async (client) => {
    const result = await client.query<{ id: string }>(
      `SELECT app.platform_create_tenant_base($1, $2, $3, $4, $5, $6, $7)::text AS id`,
      [
        options.displayName,
        options.slug,
        options.timezone ?? 'Asia/Riyadh',
        options.currency ?? 'SAR',
        options.country ?? 'SA',
        adminId,
        options.reason,
      ],
    )
    return result.rows[0]!.id
  })
}
