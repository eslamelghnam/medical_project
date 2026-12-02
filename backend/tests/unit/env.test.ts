import { describe, expect, it } from 'vitest'
import { envSchema, loadEnv } from '../../src/config/env.js'
import { testEnv } from '../config.js'

const rawEnv = () => ({
  ...testEnv(),
  TRUST_PROXY: 'false',
  SEED_ALLOWED: 'false',
  COOKIE_SECURE: 'false',
})

const productionEnv = () => ({
  ...rawEnv(),
  NODE_ENV: 'production',
  HOST: '0.0.0.0',
  CORS_ORIGIN: 'https://app.example.com',
  COOKIE_SECURE: 'true',
  TRUST_PROXY: 'true',
  SEED_ALLOWED: 'false',
  PORTAL_OTP_MODE: 'disabled',
  SESSION_PEPPER: Buffer.alloc(32, 1).toString('base64'),
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 2).toString('base64'),
  MIGRATION_DATABASE_URL: 'postgresql://postgres:StrongMigrationPassword@db.internal:5432/eyadaty',
  DATABASE_URL: 'postgresql://eyadaty_tenant_app:StrongTenantPassword@db.internal:5432/eyadaty',
  PLATFORM_DATABASE_URL: 'postgresql://eyadaty_platform_app:StrongPlatformPassword@db.internal:5432/eyadaty',
  TENANT_DB_PASSWORD: 'StrongTenantPassword',
  PLATFORM_DB_PASSWORD: 'StrongPlatformPassword',
})

describe('environment validation', () => {
  it('accepts a complete test configuration', () => {
    expect(loadEnv(rawEnv() as unknown as NodeJS.ProcessEnv)).toMatchObject({ NODE_ENV: 'test', PORT: 3099, TRUST_PROXY: false })
  })

  it('rejects a non-postgres database URL', () => {
    expect(envSchema.safeParse({ ...rawEnv(), DATABASE_URL: 'mysql://localhost/db' }).success).toBe(false)
  })

  it('rejects invalid role identifiers', () => {
    expect(envSchema.safeParse({ ...rawEnv(), TENANT_DB_USER: 'Bad-Role' }).success).toBe(false)
  })

  it('rejects an out-of-range port', () => {
    expect(envSchema.safeParse({ ...rawEnv(), PORT: 70000 }).success).toBe(false)
  })

  it('accepts an explicitly hardened production configuration', () => {
    expect(envSchema.safeParse(productionEnv()).success).toBe(true)
  })

  it('rejects example placeholders and loopback origins in production', () => {
    expect(
      envSchema.safeParse({
        ...productionEnv(),
        SESSION_PEPPER: 'replace-with-a-long-random-session-pepper-value',
        COOKIE_SECURE: 'false',
        CORS_ORIGIN: 'http://127.0.0.1:5173',
      }).success,
    ).toBe(false)
  })

  it('rejects synthetic seed or test OTP mode in production', () => {
    expect(envSchema.safeParse({ ...productionEnv(), SEED_ALLOWED: 'true' }).success).toBe(false)
    expect(envSchema.safeParse({ ...productionEnv(), PORTAL_OTP_MODE: 'test' }).success).toBe(false)
  })

  it('requires secure cookies when SameSite=None is selected', () => {
    expect(envSchema.safeParse({ ...rawEnv(), COOKIE_SAME_SITE: 'none' }).success).toBe(false)
    expect(envSchema.safeParse({ ...productionEnv(), COOKIE_SAME_SITE: 'none' }).success).toBe(true)
  })

  it('rejects placeholder database credentials in production', () => {
    expect(
      envSchema.safeParse({
        ...productionEnv(),
        DATABASE_URL: 'postgresql://eyadaty_tenant_app:change-me-tenant@127.0.0.1:5432/eyadaty_dev',
      }).success,
    ).toBe(false)
  })
})
