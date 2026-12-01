import { defineConfig } from 'drizzle-kit'

/**
 * Drizzle configuration is provided for future schema generation/introspection.
 * Phase 2 applies explicit reviewed SQL migrations through src/db/migrate.ts.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './migrations',
  dbCredentials: {
    url: process.env.MIGRATION_DATABASE_URL ?? 'postgresql://postgres:change-me-admin@127.0.0.1:5432/eyadaty_dev',
  },
  strict: true,
  verbose: true,
})
