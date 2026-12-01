import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { loadEnv } from '../config/env.js'
import { closePools, createPools } from './client.js'

const identifierPattern = /^[a-z_][a-z0-9_]*$/

function requireIdentifier(value: string, label: string): string {
  if (!identifierPattern.test(value)) {
    throw new Error(`${label} must be a lowercase SQL identifier`)
  }
  return value
}

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

export type RoleBootstrapInput = {
  tenantUser: string
  tenantPassword: string
  platformUser: string
  platformPassword: string
  tenantRole: string
  platformRole: string
}

export async function bootstrapRoles(pool: Pool, input: RoleBootstrapInput): Promise<void> {
  const tenantUser = requireIdentifier(input.tenantUser, 'TENANT_DB_USER')
  const platformUser = requireIdentifier(input.platformUser, 'PLATFORM_DB_USER')
  const tenantRole = requireIdentifier(input.tenantRole, 'TENANT_DB_ROLE')
  const platformRole = requireIdentifier(input.platformRole, 'PLATFORM_DB_ROLE')

  const forbidden = new Set(['postgres', tenantRole, platformRole])
  if (forbidden.has(tenantUser) || forbidden.has(platformUser)) {
    throw new Error('Runtime login roles must differ from postgres and the NOLOGIN group roles')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    for (const role of [tenantRole, platformRole]) {
      await client.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
            CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
          END IF;
        END
        $$
      `)
    }

    const loginRoles = [
      { role: tenantUser, password: input.tenantPassword, group: tenantRole },
      { role: platformUser, password: input.platformPassword, group: platformRole },
    ]

    for (const { role, password, group } of loginRoles) {
      const exists = await client.query<{ exists: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS exists',
        [role],
      )

      if (exists.rows[0]?.exists) {
        await client.query(
          `ALTER ROLE ${role} WITH LOGIN PASSWORD ${sqlLiteral(password)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`,
        )
      } else {
        await client.query(
          `CREATE ROLE ${role} LOGIN PASSWORD ${sqlLiteral(password)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`,
        )
      }
      await client.query(`GRANT ${group} TO ${role}`)
    }

    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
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
    await bootstrapRoles(pools.migration, {
      tenantUser: env.TENANT_DB_USER,
      tenantPassword: env.TENANT_DB_PASSWORD,
      platformUser: env.PLATFORM_DB_USER,
      platformPassword: env.PLATFORM_DB_PASSWORD,
      tenantRole: env.TENANT_DB_ROLE,
      platformRole: env.PLATFORM_DB_ROLE,
    })
    console.log(JSON.stringify({ message: 'Runtime database roles verified' }))
  } finally {
    await closePools(pools)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Role bootstrap failed')
    process.exitCode = 1
  })
}
