import dotenv from 'dotenv'
import { z } from 'zod'

dotenv.config()

const databaseUrl = z
  .string()
  .min(1, 'Database URL is required')
  .refine(
    (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
    'Database URL must use the postgres protocol',
  )

const roleName = z
  .string()
  .regex(/^[a-z_][a-z0-9_]*$/, 'Role names must be lowercase SQL identifiers')
  .min(3)
  .max(63)

const secret64 = z
  .string()
  .min(32, 'Secret must be at least 32 characters')
  .refine((value) => /^[A-Za-z0-9+/]+={0,2}$/.test(value), 'Secret must be base64 encoded')
  .refine((value) => Buffer.from(value, 'base64').length === 32, 'Secret must decode to exactly 32 bytes')

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  MIGRATION_DATABASE_URL: databaseUrl,
  DATABASE_URL: databaseUrl,
  PLATFORM_DATABASE_URL: databaseUrl,

  TENANT_DB_USER: roleName,
  TENANT_DB_PASSWORD: z.string().min(8, 'Tenant DB password placeholder must be at least 8 characters'),
  PLATFORM_DB_USER: roleName,
  PLATFORM_DB_PASSWORD: z.string().min(8, 'Platform DB password placeholder must be at least 8 characters'),
  TENANT_DB_ROLE: roleName,
  PLATFORM_DB_ROLE: roleName,

  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  CORS_ORIGIN: z.string().min(1).default('http://127.0.0.1:5173'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(120),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  SEED_ALLOWED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  // Phase 3 identity and session settings. No default credential or key is provided.
  SESSION_PEPPER: z.string().min(32, 'SESSION_PEPPER must be at least 32 characters'),
  MFA_ENCRYPTION_KEY: secret64,
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  ARGON2_MEMORY_KIB: z.coerce.number().int().min(8192).max(262144).default(19456),
  ARGON2_TIME_COST: z.coerce.number().int().min(1).max(10).default(2),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(4).default(1),
  PORTAL_OTP_MODE: z.enum(['disabled', 'test']).default('disabled'),
}).superRefine((value, context) => {
  const addIssue = (path: keyof Env, message: string) =>
    context.addIssue({ code: 'custom', path: [path], message })

  // Browsers reject SameSite=None cookies that are not also Secure.
  if (value.COOKIE_SAME_SITE === 'none' && !value.COOKIE_SECURE) {
    addIssue('COOKIE_SAME_SITE', 'COOKIE_SAME_SITE=none requires COOKIE_SECURE=true')
  }

  if (value.NODE_ENV !== 'production') return

  const placeholderPattern = /change-me|replace-with|placeholder|example/i

  let corsOrigin: URL | undefined
  try {
    corsOrigin = new URL(value.CORS_ORIGIN)
  } catch {
    corsOrigin = undefined
  }
  if (
    !corsOrigin ||
    !value.CORS_ORIGIN.startsWith('https://') ||
    /^(localhost|127\.0\.0\.1)$/i.test(corsOrigin.hostname)
  ) {
    addIssue('CORS_ORIGIN', 'Production CORS_ORIGIN must be an explicit HTTPS origin')
  }
  if (!value.COOKIE_SECURE) {
    addIssue('COOKIE_SECURE', 'Production must enable COOKIE_SECURE')
  }
  if (value.SEED_ALLOWED) {
    addIssue('SEED_ALLOWED', 'Synthetic seed data must never be enabled in production')
  }
  if (value.PORTAL_OTP_MODE !== 'disabled') {
    addIssue('PORTAL_OTP_MODE', 'Test OTP mode must never be enabled in production')
  }
  if (
    placeholderPattern.test(value.SESSION_PEPPER) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value.SESSION_PEPPER) ||
    Buffer.from(value.SESSION_PEPPER, 'base64').length < 32
  ) {
    addIssue('SESSION_PEPPER', 'Production SESSION_PEPPER must be a unique base64-encoded value of at least 32 bytes')
  }
  if (placeholderPattern.test(value.MFA_ENCRYPTION_KEY)) {
    addIssue('MFA_ENCRYPTION_KEY', 'Production MFA_ENCRYPTION_KEY must be a unique generated key')
  }
  for (const [path, secret] of [
    ['TENANT_DB_PASSWORD', value.TENANT_DB_PASSWORD],
    ['PLATFORM_DB_PASSWORD', value.PLATFORM_DB_PASSWORD],
  ] as const) {
    if (placeholderPattern.test(secret)) addIssue(path, 'Production database passwords must not be placeholders')
  }
  for (const [path, url] of [
    ['MIGRATION_DATABASE_URL', value.MIGRATION_DATABASE_URL],
    ['DATABASE_URL', value.DATABASE_URL],
    ['PLATFORM_DATABASE_URL', value.PLATFORM_DATABASE_URL],
  ] as const) {
    if (placeholderPattern.test(url) || /@(?:localhost|127\.0\.0\.1)(?::|\/)/i.test(url)) {
      addIssue(path, 'Production database URLs must not use placeholders or loopback hosts')
    }
  }
})

export type Env = z.infer<typeof envSchema>

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(raw)
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ')
    throw new Error(`Invalid environment configuration: ${details}`)
  }
  return parsed.data
}
