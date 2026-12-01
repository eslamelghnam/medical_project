import path from 'node:path'
import { rm } from 'node:fs/promises'
import EmbeddedPostgres from 'embedded-postgres'
import { bootstrapRoles } from '../../src/db/bootstrapRoles.js'
import { closePools, createPools, type Pools } from '../../src/db/client.js'
import { runMigrations } from '../../src/db/migrate.js'
import { dbRolePassword, testEnv } from '../config.js'

export type TestDatabase = {
  pools: Pools
  stop: () => Promise<void>
}

export async function startTestDatabase(): Promise<TestDatabase> {
  const env = testEnv()
  const dataDir = path.resolve(process.cwd(), '.test-pg')
  await rm(dataDir, { recursive: true, force: true })

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    port: 55432,
    user: 'postgres',
    password: 'test-admin',
    persistent: false,
    autoRehydrateSymlinks: true,
    onLog: () => undefined,
    onError: () => undefined,
  })

  await pg.initialise()
  await pg.start()
  await pg.createDatabase('eyadaty_test')

  const pools = createPools({
    tenantUrl: env.DATABASE_URL,
    platformUrl: env.PLATFORM_DATABASE_URL,
    migrationUrl: env.MIGRATION_DATABASE_URL,
    max: 5,
  })

  await bootstrapRoles(pools.migration, {
    tenantUser: 'eyadaty_tenant_app',
    tenantPassword: dbRolePassword,
    platformUser: 'eyadaty_platform_app',
    platformPassword: dbRolePassword,
    tenantRole: 'eyadaty_tenant_role',
    platformRole: 'eyadaty_platform_role',
  })
  await runMigrations(pools.migration)

  return {
    pools,
    stop: async () => {
      await closePools(pools)
      await pg.stop()
      await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
    },
  }
}
