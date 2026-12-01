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

export function createPools(options: {
  tenantUrl: string
  platformUrl: string
  migrationUrl: string
  max: number
}): Pools {
  return {
    tenant: new Pool({ connectionString: options.tenantUrl, max: options.max }),
    platform: new Pool({ connectionString: options.platformUrl, max: options.max }),
    migration: new Pool({ connectionString: options.migrationUrl, max: 2 }),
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
