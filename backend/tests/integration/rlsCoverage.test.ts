import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startTestDatabase, type TestDatabase } from './pg.js'

// These are the tenant-owned tables. Each must have ENABLE ROW LEVEL SECURITY,
// FORCE ROW LEVEL SECURITY and at least one policy. The list is explicit so a
// future table cannot silently escape coverage: the classification test below
// compares it with every public table that has a tenant_id column.
const TENANT_OWNED_TABLES = [
  'access_logs',
  'allergies',
  'appointment_status_events',
  'appointments',
  'audit_logs',
  'billing_invoices',
  'billing_notification_outbox',
  'billing_refunds',
  'branches',
  'clinic_settings',
  'contraindication_checks',
  'departments',
  'diagnoses',
  'doctors',
  'encounter_notes',
  'encounters',
  'file_objects',
  'lab_order_events',
  'lab_orders',
  'lab_results',
  'medications',
  'mrn_counters',
  'observations',
  'patient_documents',
  'patient_portal_access',
  'patients',
  'payment_attempts',
  'payment_webhook_events',
  'portal_messages',
  'prescription_items',
  'prescriptions',
  'tenant_memberships',
  'user_permission_overrides',
] as const

// These carry tenant ids but are platform-owned ledgers/control tables, not
// tenant-application tables. They are intentionally not under tenant RLS.
const PLATFORM_OWNED_TENANT_TABLES = [
  'account_activations',
  'subscription_history',
  'tenant_status_history',
  'tenant_subscriptions',
  'tenants',
] as const

let db: TestDatabase

beforeAll(async () => {
  db = await startTestDatabase()
}, 180_000)

afterAll(async () => {
  await db?.stop()
})

describe('exhaustive tenant RLS coverage', () => {
  it('enables and forces RLS with a policy on every tenant-owned table', async () => {
    const tables = await db.pools.migration.query<{
      tablename: string
      rowsecurity: boolean
      forcerowsecurity: boolean
    }>(
      `SELECT c.relname AS tablename,
              c.relrowsecurity AS rowsecurity,
              c.relforcerowsecurity AS forcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND c.relname = ANY($1::text[])
        ORDER BY c.relname`,
      [[...TENANT_OWNED_TABLES]],
    )

    expect(tables.rows).toHaveLength(TENANT_OWNED_TABLES.length)
    expect(tables.rows.map((row) => row.tablename)).toEqual([...TENANT_OWNED_TABLES].sort())
    for (const row of tables.rows) {
      expect(row.rowsecurity, `RLS missing on ${row.tablename}`).toBe(true)
      expect(row.forcerowsecurity, `FORCE RLS missing on ${row.tablename}`).toBe(true)
    }

    const policies = await db.pools.migration.query<{ tablename: string; policyCount: string }>(
      `SELECT tablename, count(*)::text AS "policyCount"
         FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = ANY($1::text[])
        GROUP BY tablename
        ORDER BY tablename`,
      [[...TENANT_OWNED_TABLES]],
    )
    expect(policies.rows).toHaveLength(TENANT_OWNED_TABLES.length)
    for (const row of policies.rows) {
      expect(Number(row.policyCount), `No RLS policy on ${row.tablename}`).toBeGreaterThan(0)
    }
  })

  it('classifies every public table with a tenant_id column as tenant-owned or platform-owned', async () => {
    const result = await db.pools.migration.query<{ tablename: string }>(
      `SELECT DISTINCT c.relname AS tablename
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_attribute a ON a.attrelid = c.oid
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND a.attname = 'tenant_id'
          AND a.attnum > 0
          AND NOT a.attisdropped`,
    )
    const observed = result.rows.map((row) => row.tablename).sort()
    const expected = [...TENANT_OWNED_TABLES, ...PLATFORM_OWNED_TENANT_TABLES].sort()
    expect(observed).toEqual(expected)
  })

  it('keeps BYPASSRLS and SUPERUSER off every runtime role', async () => {
    const result = await db.pools.migration.query<{
      rolname: string
      rolsuper: boolean
      rolbypassrls: boolean
    }>(
      `SELECT rolname, rolsuper, rolbypassrls
         FROM pg_roles
        WHERE rolname = ANY($1::text[])
        ORDER BY rolname`,
      [['eyadaty_tenant_role', 'eyadaty_platform_role', 'eyadaty_tenant_app', 'eyadaty_platform_app']],
    )
    expect(result.rows).toHaveLength(4)
    for (const row of result.rows) {
      expect(row.rolsuper, `${row.rolname} is superuser`).toBe(false)
      expect(row.rolbypassrls, `${row.rolname} bypasses RLS`).toBe(false)
    }
  })
})
