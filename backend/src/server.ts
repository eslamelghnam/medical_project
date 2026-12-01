import { buildApp } from './app.js'
import { createAuthContext } from './auth/context.js'
import { loadEnv } from './config/env.js'
import { checkDatabaseDependencies, closePools, createPools } from './db/client.js'

async function main(): Promise<void> {
  const env = loadEnv()
  const pools = createPools({
    tenantUrl: env.DATABASE_URL,
    platformUrl: env.PLATFORM_DATABASE_URL,
    migrationUrl: env.MIGRATION_DATABASE_URL,
    max: env.DB_POOL_MAX,
  })

  const app = await buildApp({
    config: env,
    checkDependencies: () => checkDatabaseDependencies(pools),
    authContext: createAuthContext(env, pools),
  })

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting_down')
    await app.close()
    await closePools(pools)
    process.exit(0)
  }

  process.once('SIGINT', () => void shutdown('SIGINT'))
  process.once('SIGTERM', () => void shutdown('SIGTERM'))

  await app.listen({ host: env.HOST, port: env.PORT })
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Server startup failed'
  process.stderr.write(`${message}\n`)
  process.exit(1)
})
