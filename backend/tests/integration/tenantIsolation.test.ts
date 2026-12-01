import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../../src/app.js'
import { checkDatabaseDependencies, withTenantTransaction } from '../../src/db/client.js'
import { migrationStatus } from '../../src/db/migrate.js'
import { seedFoundationalData } from '../../src/db/seed.js'
import { testEnv } from '../config.js'
import { startTestDatabase, type TestDatabase } from './pg.js'

let db: TestDatabase
let tenantA: string
let tenantB: string
let branchA: string

beforeAll(async () => {
  db = await startTestDatabase()

  const a = await db.pools.platform.query<{ tenant_id: string }>(
    `INSERT INTO tenants (display_name, slug, status) VALUES ('Tenant A synthetic', 'rls-a', 'active')
     ON CONFLICT (slug) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING tenant_id`,
  )
  const b = await db.pools.platform.query<{ tenant_id: string }>(
    `INSERT INTO tenants (display_name, slug, status) VALUES ('Tenant B synthetic', 'rls-b', 'active')
     ON CONFLICT (slug) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING tenant_id`,
  )
  tenantA = a.rows[0]!.tenant_id
  tenantB = b.rows[0]!.tenant_id

  await withTenantTransaction(db.pools.tenant, tenantA, async (client) => {
    const result = await client.query<{ branch_id: string }>(
      `INSERT INTO branches (tenant_id, name, is_main) VALUES ($1, 'Branch A', true)
       ON CONFLICT (tenant_id, name) WHERE deleted_at IS NULL DO UPDATE SET is_main = EXCLUDED.is_main
       RETURNING branch_id`,
      [tenantA],
    )
    branchA = result.rows[0]!.branch_id
  })

  await withTenantTransaction(db.pools.tenant, tenantB, async (client) => {
    await client.query(
      `INSERT INTO branches (tenant_id, name, is_main) VALUES ($1, 'Branch B', true)
       ON CONFLICT (tenant_id, name) WHERE deleted_at IS NULL DO NOTHING`,
      [tenantB],
    )
  })
}, 180_000)

afterAll(async () => {
  await db?.stop()
})

describe('backend startup with real pools', () => {
  it('reports ready when both runtime pools can reach the database', async () => {
    const app = await buildApp({
      config: testEnv(),
      checkDependencies: () => checkDatabaseDependencies(db.pools),
    })
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/ready' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ status: 'ready', dependencies: { database: 'ok' } })
    } finally {
      await app.close()
    }
  })
})

describe('migrations and runtime roles', () => {
  it('applies all explicit migrations exactly once', async () => {
    const records = await migrationStatus(db.pools.migration)
    expect(records.map((record) => record.name)).toEqual([
      '0001_foundation.sql',
      '0002_rls.sql',
      '0003_identity_access.sql',
      '0004_platform_management.sql',
      '0005_clinic_management.sql',
      '0006_owner_clinician.sql',
      '0007_clinical_core.sql',
      '0008_clinical_hardening.sql',
      '0009_phase7_records.sql',
      '0010_phase8_clinical_portal.sql',
      '0011_phase9_billing_foundation.sql',
      '0012_phase10_hardening.sql',
      '0013_actor_context_hardening.sql',
    ])
  })

  it('uses runtime roles without superuser or BYPASSRLS', async () => {
    const result = await db.pools.migration.query<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ($1, $2)`,
      ['eyadaty_tenant_app', 'eyadaty_platform_app'],
    )
    expect(result.rows).toHaveLength(2)
    expect(result.rows.every((role) => !role.rolsuper && !role.rolbypassrls)).toBe(true)
  })
})

describe('RLS tenant isolation', () => {
  it('returns only rows owned by the current tenant', async () => {
    const rows = await withTenantTransaction(db.pools.tenant, tenantA, async (client) => {
      const result = await client.query<{ tenant_id: string }>('SELECT tenant_id FROM branches')
      return result.rows
    })
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((row) => row.tenant_id === tenantA)).toBe(true)
  })

  it('blocks cross-tenant update and delete', async () => {
    const result = await withTenantTransaction(db.pools.tenant, tenantB, async (client) => {
      const update = await client.query('UPDATE branches SET name = $1 WHERE branch_id = $2', ['hacked', branchA])
      const remove = await client.query('DELETE FROM branches WHERE branch_id = $1', [branchA])
      return { updated: update.rowCount ?? 0, deleted: remove.rowCount ?? 0 }
    })
    expect(result).toEqual({ updated: 0, deleted: 0 })
  })

  it('returns no rows when tenant context is missing', async () => {
    const client = await db.pools.tenant.connect()
    try {
      const result = await client.query('SELECT branch_id FROM branches')
      expect(result.rows).toHaveLength(0)
    } finally {
      client.release()
    }
  })

  it('fails closed when tenant context is invalid', async () => {
    const client = await db.pools.tenant.connect()
    try {
      await client.query('BEGIN')
      await client.query("SELECT set_config('app.current_tenant_id', 'not-a-uuid', true)")
      await expect(client.query('SELECT branch_id FROM branches')).rejects.toThrow()
      await client.query('ROLLBACK')
    } finally {
      client.release()
    }
  })

  it('does not leak context after a rolled-back transaction', async () => {
    await withTenantTransaction(db.pools.tenant, tenantA, async () => {
      throw new Error('forced rollback')
    }).catch(() => undefined)

    const client = await db.pools.tenant.connect()
    try {
      const result = await client.query('SELECT branch_id FROM branches')
      expect(result.rows).toHaveLength(0)
    } finally {
      client.release()
    }
  })

  it('denies platform role access to tenant-owned tables', async () => {
    const client = await db.pools.platform.connect()
    try {
      await expect(client.query('SELECT branch_id FROM branches')).rejects.toThrow(/permission denied/i)
    } finally {
      client.release()
    }
  })

  it('keeps tenant audit log append-only', async () => {
    const result = await withTenantTransaction(db.pools.tenant, tenantA, async (client) => {
      const insert = await client.query(
        `INSERT INTO audit_logs (tenant_id, action, entity_type) VALUES ($1, 'rls_test', 'branch') RETURNING audit_id`,
        [tenantA],
      )
      expect(insert.rowCount).toBe(1)
      await expect(client.query('UPDATE audit_logs SET action = $1', ['changed'])).rejects.toThrow(/permission denied/i)
      return insert.rows[0]!.audit_id
    })
    expect(result).toBeTruthy()
  })

  it('rejects cross-tenant writes in WITH CHECK', async () => {
    const client = await db.pools.tenant.connect()
    try {
      await client.query('BEGIN')
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA])
      await expect(
        client.query(`INSERT INTO branches (tenant_id, name) VALUES ($1, 'Cross tenant')`, [tenantB]),
      ).rejects.toThrow(/row-level security/i)
      await client.query('ROLLBACK')
    } finally {
      client.release()
    }
  })
})

describe('synthetic seed', () => {
  it('seeds only clearly fictional foundational records', async () => {
    const summary = await seedFoundationalData(db.pools, 'test')
    expect(summary.tenants).toBe(2)
    expect(summary.notice).toContain('fictional')
    const patients = await db.pools.migration.query<{ total: string }>(
      'SELECT count(*)::text AS total FROM patients',
    )
    expect(Number(patients.rows[0]?.total)).toBe(0)
  })
})
