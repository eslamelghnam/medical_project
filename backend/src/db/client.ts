import { randomUUID } from 'node:crypto'
import { Pool, type PoolClient, type QueryResultRow } from 'pg'
import { z } from 'zod'
import { AppError, zodFieldErrors } from '../lib/errors.js'

const tenantIdSchema = z.string().uuid()

export type Pools = {
  tenant: Pool
  platform: Pool
  migration: Pool
}

function createPool(connectionString: string, max: number): Pool {
  const pool = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 30_000,
    keepAlive: true,
  })
  // Managed PostgreSQL poolers (Supabase/Supavisor) can close idle clients.
  // Without this listener pg emits an unhandled 'error' event and crashes the API.
  pool.on('error', (error) => {
    const message = error instanceof Error ? error.message : 'unknown database pool error'
    process.stderr.write(`database pool idle client error: ${message}\n`)
  })
  return pool
}

export function createPools(options: {
  tenantUrl: string
  platformUrl: string
  migrationUrl: string
  max: number
}): Pools {
  return {
    tenant: createPool(options.tenantUrl, options.max),
    platform: createPool(options.platformUrl, options.max),
    migration: createPool(options.migrationUrl, 2),
  }
}

export async function closePools(pools: Pools): Promise<void> {
  await Promise.all([pools.tenant.end(), pools.platform.end(), pools.migration.end()])
}

/**
 * Runs work inside a transaction with a transaction-scoped tenant context.
 * `set_config(..., true)` is LOCAL to the transaction, so releasing the client
 * cannot leak the tenant into another request.
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  tenantId: string,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const parsed = tenantIdSchema.safeParse(tenantId)
  if (!parsed.success) {
    throw new AppError({
      status: 400,
      code: 'INVALID_TENANT_CONTEXT',
      message: 'معرّف العيادة غير صالح.',
      fieldErrors: zodFieldErrors(parsed.error),
    })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [parsed.data])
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

export function newRequestId(): string {
  return randomUUID()
}

export type DependencyStatus = {
  database: 'ok' | 'unavailable'
}

export async function checkDatabaseDependencies(pools: Pools): Promise<DependencyStatus> {
  const results = await Promise.allSettled([
    pools.tenant.query<QueryResultRow>('SELECT 1 AS ok'),
    pools.platform.query<QueryResultRow>('SELECT 1 AS ok'),
  ])
  return {
    database: results.every((result) => result.status === 'fulfilled') ? 'ok' : 'unavailable',
  }
}
