import type { Env } from '../src/config/env.js'

export const dbRolePassword = 'SyntheticTestPassword2026'

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: 3099,
    LOG_LEVEL: 'silent',
    MIGRATION_DATABASE_URL: 'postgresql://postgres:test-admin@127.0.0.1:55432/eyadaty_test',
    DATABASE_URL: 'postgresql://eyadaty_tenant_app:SyntheticTestPassword2026@127.0.0.1:55432/eyadaty_test',
    PLATFORM_DATABASE_URL: 'postgresql://eyadaty_platform_app:SyntheticTestPassword2026@127.0.0.1:55432/eyadaty_test',
    TENANT_DB_USER: 'eyadaty_tenant_app',
    TENANT_DB_PASSWORD: dbRolePassword,
    PLATFORM_DB_USER: 'eyadaty_platform_app',
    PLATFORM_DB_PASSWORD: dbRolePassword,
    TENANT_DB_ROLE: 'eyadaty_tenant_role',
    PLATFORM_DB_ROLE: 'eyadaty_platform_role',
    DB_POOL_MAX: 5,
    CORS_ORIGIN: 'http://127.0.0.1:5173',
    RATE_LIMIT_WINDOW_MS: 60_000,
    RATE_LIMIT_MAX: 120,
    TRUST_PROXY: false,
    SEED_ALLOWED: false,
    SESSION_PEPPER: 'synthetic-session-pepper-not-for-production',
    MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    COOKIE_SECURE: false,
    SESSION_IDLE_MINUTES: 30,
    SESSION_ABSOLUTE_HOURS: 12,
    LOGIN_MAX_ATTEMPTS: 5,
    LOGIN_LOCK_MINUTES: 15,
    ARGON2_MEMORY_KIB: 8192,
    ARGON2_TIME_COST: 1,
    ARGON2_PARALLELISM: 1,
    PORTAL_OTP_MODE: 'test',
    ...overrides,
  } as unknown as Env
}

export const syntheticPassword = 'Synthetic-Test-Password-2026!'
