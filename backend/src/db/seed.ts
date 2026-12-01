import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { loadEnv } from '../config/env.js'
import { closePools, createPools, withTenantTransaction, type Pools } from './client.js'

const SYNTHETIC_EMAIL_DOMAIN = 'synthetic.example'

export type SeedSummary = {
  tenants: number
  users: number
  branches: number
  memberships: number
  notice: string
}

const permissionCodes = [
  'tenant.settings.view',
  'tenant.settings.manage',
  'tenant.patients.read',
  'tenant.appointments.read',
  'tenant.queue.manage',
]

const rolePermissionMap: Record<string, string[]> = {
  tenant_owner: permissionCodes,
  doctor: ['tenant.patients.read', 'tenant.appointments.read'],
  receptionist: ['tenant.patients.read', 'tenant.appointments.read', 'tenant.queue.manage'],
}

async function insertTenant(pool: Pool, displayName: string, slug: string): Promise<string> {
  const result = await pool.query<{ tenant_id: string }>(
    `INSERT INTO tenants (display_name, slug, status)
     VALUES ($1, $2, 'active')
     ON CONFLICT (slug) DO UPDATE SET display_name = EXCLUDED.display_name
     RETURNING tenant_id`,
    [displayName, slug],
  )
  return result.rows[0]!.tenant_id
}

async function insertUser(pool: Pool, fullName: string, localPart: string): Promise<string> {
  const result = await pool.query<{ user_id: string }>(
    `INSERT INTO users (full_name, primary_email, status)
     VALUES ($1, $2, 'active')
     ON CONFLICT (primary_email) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING user_id`,
    [fullName, `${localPart}@${SYNTHETIC_EMAIL_DOMAIN}`],
  )
  return result.rows[0]!.user_id
}

async function insertRole(pool: Pool, name: string): Promise<string> {
  const result = await pool.query<{ role_id: string }>(
    `INSERT INTO roles (scope, name, description, is_system)
     VALUES ('tenant', $1, $2, true)
     ON CONFLICT (scope, name) DO UPDATE SET description = EXCLUDED.description
     RETURNING role_id`,
    [name, `Synthetic foundational role: ${name}`],
  )
  return result.rows[0]!.role_id
}

export async function seedFoundationalData(pools: Pools, nodeEnv = 'development'): Promise<SeedSummary> {
  if (nodeEnv === 'production') {
    throw new Error('Synthetic seed data is forbidden in production')
  }

  const platform = pools.platform
  const tenantAlpha = await insertTenant(
    platform,
    'ط¹ظٹط§ط¯ط© طھط¬ط±ظٹط¨ظٹط© ط£ظ„ظپط§ â€” ط¨ظٹط§ظ†ط§طھ ط؛ظٹط± ط­ظ‚ظٹظ‚ظٹط©',
    'synthetic-alpha',
  )
  const tenantBeta = await insertTenant(
    platform,
    'ظ…ط±ظƒط² طھط¬ط±ظٹط¨ظٹ ط¨ظٹطھط§ â€” ط¨ظٹط§ظ†ط§طھ ط؛ظٹط± ط­ظ‚ظٹظ‚ظٹط©',
    'synthetic-beta',
  )

  const users = {
    ownerAlpha: await insertUser(platform, 'ظ…ط§ظ„ظƒ طھط¬ط±ظٹط¨ظٹ ط£ظ„ظپط§', 'owner.alpha'),
    ownerBeta: await insertUser(platform, 'ظ…ط§ظ„ظƒ طھط¬ط±ظٹط¨ظٹ ط¨ظٹطھط§', 'owner.beta'),
    doctorAlpha: await insertUser(platform, 'ط·ط¨ظٹط¨ طھط¬ط±ظٹط¨ظٹ ط£ظ„ظپط§', 'doctor.alpha'),
  }

  const roles = {
    tenantOwner: await insertRole(platform, 'tenant_owner'),
    doctor: await insertRole(platform, 'doctor'),
    receptionist: await insertRole(platform, 'receptionist'),
  }

  for (const code of permissionCodes) {
    await platform.query(
      `INSERT INTO permissions (code, scope, description)
       VALUES ($1, 'tenant', $2)
       ON CONFLICT (code) DO NOTHING`,
      [code, `Synthetic foundational permission: ${code}`],
    )
  }

  for (const [roleName, codes] of Object.entries(rolePermissionMap)) {
    await platform.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT r.role_id, p.permission_id
       FROM roles r
       CROSS JOIN permissions p
       WHERE r.scope = 'tenant' AND r.name = $1 AND p.code = ANY($2::text[])
       ON CONFLICT DO NOTHING`,
      [roleName, codes],
    )
  }

  await platform.query(
    `INSERT INTO platform_audit_logs (action, target_type, target_id, reason)
     VALUES ('synthetic_seed', 'foundational_data', 'phase_2', 'Safe synthetic development seed')`,
  )

  let branches = 0
  let memberships = 0

  const tenantSeeds = [
    {
      tenantId: tenantAlpha,
      branchName: 'ط§ظ„ظپط±ط¹ ط§ظ„طھط¬ط±ظٹط¨ظٹ ط§ظ„ط±ط¦ظٹط³ظٹ ط£ظ„ظپط§',
      departmentName: 'ظ‚ط³ظ… طھط¬ط±ظٹط¨ظٹ ط£ظ„ظپط§',
      ownerId: users.ownerAlpha,
      doctorId: users.doctorAlpha,
      roleId: roles.tenantOwner,
      doctorRoleId: roles.doctor,
    },
    {
      tenantId: tenantBeta,
      branchName: 'ط§ظ„ظپط±ط¹ ط§ظ„طھط¬ط±ظٹط¨ظٹ ط§ظ„ط±ط¦ظٹط³ظٹ ط¨ظٹطھط§',
      departmentName: 'ظ‚ط³ظ… طھط¬ط±ظٹط¨ظٹ ط¨ظٹطھط§',
      ownerId: users.ownerBeta,
      doctorId: users.ownerBeta,
      roleId: roles.tenantOwner,
      doctorRoleId: roles.receptionist,
    },
  ]

  for (const seed of tenantSeeds) {
    await withTenantTransaction(pools.tenant, seed.tenantId, async (client) => {
      const branchResult = await client.query<{ branch_id: string }>(
        `INSERT INTO branches (tenant_id, name, is_main, status, created_by)
         VALUES ($1, $2, true, 'active', $3)
         ON CONFLICT (tenant_id, name) WHERE deleted_at IS NULL
         DO UPDATE SET is_main = EXCLUDED.is_main
         RETURNING branch_id`,
        [seed.tenantId, seed.branchName, seed.ownerId],
      )
      const branchId = branchResult.rows[0]!.branch_id
      branches += 1

      await client.query(
        `INSERT INTO departments (tenant_id, branch_id, name, status, created_by)
         VALUES ($1, $2, $3, 'active', $4)
         ON CONFLICT (tenant_id, name) WHERE deleted_at IS NULL DO NOTHING`,
        [seed.tenantId, branchId, seed.departmentName, seed.ownerId],
      )

      await client.query(
        `INSERT INTO clinic_settings (tenant_id, branch_id, settings_json)
         VALUES ($1, NULL, $2::jsonb)
         ON CONFLICT (tenant_id) WHERE branch_id IS NULL DO NOTHING`,
        [seed.tenantId, JSON.stringify({ timezone: 'Asia/Riyadh', slotMinutes: 20, demo: true })],
      )

      const ownerMembership = await client.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, branch_id, status, accepted_at, invited_by)
         VALUES ($1, $2, $3, $4, 'active', now(), $2)
         ON CONFLICT (tenant_id, user_id) WHERE status = 'active' DO NOTHING`,
        [seed.tenantId, seed.ownerId, seed.roleId, branchId],
      )
      const doctorMembership = await client.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, branch_id, status, accepted_at, invited_by)
         VALUES ($1, $2, $3, $4, 'active', now(), $5)
         ON CONFLICT (tenant_id, user_id) WHERE status = 'active' DO NOTHING`,
        [seed.tenantId, seed.doctorId, seed.doctorRoleId, branchId, seed.ownerId],
      )
      memberships += (ownerMembership.rowCount ?? 0) + (doctorMembership.rowCount ?? 0)

      await client.query(
        `INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, reason, request_id)
         VALUES ($1, $2, 'synthetic_seed', 'tenant', $1, 'Synthetic foundational seed', $3)`,
        [seed.tenantId, seed.ownerId, 'seed-phase-2'],
      )
    })
  }

  return {
    tenants: 2,
    users: Object.keys(users).length,
    branches,
    memberships,
    notice: 'All seeded records are fictional synthetic data and are not real patients or clinics.',
  }
}

async function main(): Promise<void> {
  const env = loadEnv()
  if (!env.SEED_ALLOWED) {
    throw new Error('Set SEED_ALLOWED=true explicitly to run the synthetic seed')
  }
  const pools = createPools({
    tenantUrl: env.DATABASE_URL,
    platformUrl: env.PLATFORM_DATABASE_URL,
    migrationUrl: env.MIGRATION_DATABASE_URL,
    max: env.DB_POOL_MAX,
  })

  try {
    const result = await seedFoundationalData(pools, env.NODE_ENV)
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await closePools(pools)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Seed failed')
    process.exitCode = 1
  })
}

