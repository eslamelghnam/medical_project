import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { loadEnv } from '../config/env.js'
import { closePools, createPools } from './client.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const migrationsDir = path.resolve(here, '../../migrations')
// Stable application-level lock key ("EYAD"). Prevents two app instances from
// applying the same forward-only migration concurrently. The lock is released
// by COMMIT/ROLLBACK because pg_advisory_xact_lock is transaction-scoped.
const MIGRATION_LOCK_KEY = 1_164_805_828

export type MigrationRecord = {
  name: string
  checksum: string
  appliedAt: Date
}

async function ensureMigrationTable(client: { query: (sql: string) => Promise<unknown> }): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `)
}

async function readMigrations(): Promise<Array<{ name: string; sql: string; checksum: string }>> {
  const files = (await readdir(migrationsDir))
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort((left, right) => Number(left.slice(0, 4)) - Number(right.slice(0, 4)))

  for (const [index, name] of files.entries()) {
    const sequence = Number(name.slice(0, 4))
    if (sequence !== index + 1) {
      throw new Error(`Migration sequence gap detected at ${name}; expected ${String(index + 1).padStart(4, '0')}_`)
    }
  }

  return Promise.all(
    files.map(async (name) => {
      const sql = await readFile(path.join(migrationsDir, name), 'utf8')
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') }
    }),
  )
}

export async function runMigrations(pool: Pool): Promise<{ applied: string[]; skipped: string[] }> {
  const client = await pool.connect()
  const applied: string[] = []
  const skipped: string[] = []

  try {
    await client.query('BEGIN')
    await client.query("SET LOCAL statement_timeout = '5min'")
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY])
    await ensureMigrationTable(client)
    const existing = await client.query<{ name: string; checksum: string }>(
      'SELECT name, checksum FROM schema_migrations',
    )
    const byName = new Map(existing.rows.map((row) => [row.name, row.checksum]))

    for (const migration of await readMigrations()) {
      const previousChecksum = byName.get(migration.name)
      if (previousChecksum) {
        if (previousChecksum !== migration.checksum) {
          throw new Error(
            `Migration ${migration.name} was modified after being applied. Create a new forward migration instead.`,
          )
        }
        skipped.push(migration.name)
        continue
      }

      await client.query(migration.sql)
      await client.query(
        'INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)',
        [migration.name, migration.checksum],
      )
      applied.push(migration.name)
    }

    await client.query('COMMIT')
    return { applied, skipped }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function migrationStatus(pool: Pool): Promise<MigrationRecord[]> {
  // Status is strictly read-only. Only runMigrations may create the table.
  const exists = await pool.query<{ regclass: string | null }>(
    "SELECT to_regclass('public.schema_migrations')::text AS regclass",
  )
  if (!exists.rows[0]?.regclass) return []
  const result = await pool.query<MigrationRecord>(
    'SELECT name, checksum, applied_at AS "appliedAt" FROM schema_migrations ORDER BY name',
  )
  return result.rows
}

async function main(): Promise<void> {
  const env = loadEnv()
  const pools = createPools({
    tenantUrl: env.DATABASE_URL,
    platformUrl: env.PLATFORM_DATABASE_URL,
    migrationUrl: env.MIGRATION_DATABASE_URL,
    max: env.DB_POOL_MAX,
  })

  try {
    if (process.argv.includes('--status')) {
      const records = await migrationStatus(pools.migration)
      console.log(JSON.stringify({ migrations: records }, null, 2))
      return
    }

    const result = await runMigrations(pools.migration)
    console.log(
      JSON.stringify(
        { message: 'Migrations complete', applied: result.applied, skipped: result.skipped },
        null,
        2,
      ),
    )
  } finally {
    await closePools(pools)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Migration failed')
    process.exitCode = 1
  })
}
