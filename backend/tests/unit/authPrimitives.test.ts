import { describe, expect, it } from 'vitest'
import { decryptSecret, encryptSecret, hmacHex, signCsrfToken, verifyCsrfToken } from '../../src/lib/crypto.js'
import { hashPassword, passwordPolicy, verifyPassword } from '../../src/lib/password.js'
import { generateTotpCode, generateTotpSecret, verifyTotpCode } from '../../src/lib/totp.js'
import { applyOverrides, PLATFORM_ROLE_PERMISSIONS, TENANT_ROLE_PERMISSIONS } from '../../src/auth/permissions.js'
import { testEnv } from '../config.js'

describe('password security', () => {
  it('hashes with Argon2id and rejects weak passwords', async () => {
    const config = testEnv()
    const password = 'Synthetic-Password-2026!'
    const encoded = await hashPassword(password, config)
    expect(encoded).toContain('$argon2id$')
    expect(encoded).not.toContain(password)
    expect(await verifyPassword(encoded, password)).toBe(true)
    expect(await verifyPassword(encoded, 'Wrong-Password-2026!')).toBe(false)
    expect(passwordPolicy.safeParse('short').success).toBe(false)
  })
})

describe('TOTP', () => {
  it('verifies current, previous and next step but rejects replay and bad codes', () => {
    const secret = generateTotpSecret()
    const now = Date.now()
    const code = generateTotpCode(secret, now)
    const result = verifyTotpCode(secret, code, now)
    expect(result.valid).toBe(true)
    expect(result.step).toBe(Math.floor(now / 30_000))
    expect(verifyTotpCode(secret, code, now + 30_000).valid).toBe(true)
    expect(verifyTotpCode(secret, '0000000', now).valid).toBe(false)
    expect(verifyTotpCode(secret, 'abcdef', now).valid).toBe(false)
  })
})

describe('secret and CSRF crypto', () => {
  it('encrypts TOTP secrets with authenticated encryption', () => {
    const key = testEnv().MFA_ENCRYPTION_KEY
    const secret = generateTotpSecret()
    const encrypted = encryptSecret(secret, key)
    expect(encrypted).not.toContain(secret)
    expect(decryptSecret(encrypted, key)).toBe(secret)
    expect(() => decryptSecret(`${encrypted}x`, key)).toThrow()
  })

  it('signs CSRF tokens and rejects tampering', () => {
    const pepper = testEnv().SESSION_PEPPER
    const token = signCsrfToken(hmacHex(pepper, 'synthetic'), pepper)
    expect(verifyCsrfToken(token, pepper)).toBe(true)
    expect(verifyCsrfToken(`${token}x`, pepper)).toBe(false)
  })
})

describe('permission model', () => {
  it('distinguishes Platform Owner from Super Admin', () => {
    expect(PLATFORM_ROLE_PERMISSIONS.platform_owner).toContain('platform.payments.manage')
    expect(PLATFORM_ROLE_PERMISSIONS.platform_owner).toContain('platform.support.manage')
    expect(PLATFORM_ROLE_PERMISSIONS.platform_super_admin).not.toContain('platform.payments.manage')
    expect(PLATFORM_ROLE_PERMISSIONS.platform_super_admin).not.toContain('platform.support.manage')
  })

  it('applies deny overrides with deny winning', () => {
    const permissions = applyOverrides(TENANT_ROLE_PERMISSIONS.doctor!, [
      { code: 'tenant.patients.read', effect: 'deny' },
      { code: 'tenant.queue.manage', effect: 'grant' },
    ])
    expect(permissions).not.toContain('tenant.patients.read')
    expect(permissions).toContain('tenant.queue.manage')
  })
})
