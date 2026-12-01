import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const STEP_MS = 30_000
const CODE_DIGITS = 6

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20))
}

export function encodeBase32(bytes: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return output
}

function decodeBase32(input: string): Buffer {
  const normalized = input.toUpperCase().replace(/=+$/, '')
  if (!/^[A-Z2-7]+$/.test(normalized)) throw new Error('Invalid base32 secret')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const character of normalized) {
    const index = BASE32_ALPHABET.indexOf(character)
    if (index < 0) throw new Error('Invalid base32 secret')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

function codeForStep(secret: string, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest()
  const offset = digest[digest.length - 1]! & 0x0f
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    (digest[offset + 1]! << 16) |
    (digest[offset + 2]! << 8) |
    digest[offset + 3]!
  return String(binary % 1_000_000).padStart(CODE_DIGITS, '0')
}

export function generateTotpCode(secret: string, now = Date.now()): string {
  return codeForStep(secret, Math.floor(now / STEP_MS))
}

export function totpUri(secret: string, account: string, issuer = 'Eyadaty Pro'): string {
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(CODE_DIGITS),
    period: String(STEP_MS / 1000),
  })
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?${params.toString()}`
}

export function verifyTotpCode(
  secret: string,
  code: string,
  now = Date.now(),
  window = 1,
): { valid: boolean; step?: number } {
  const candidate = code.replace(/[\s-]/g, '')
  if (!/^\d{6}$/.test(candidate)) return { valid: false }
  const currentStep = Math.floor(now / STEP_MS)

  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset
    if (step < 0) continue
    const expected = codeForStep(secret, step)
    const a = Buffer.from(expected)
    const b = Buffer.from(candidate)
    if (a.length === b.length && timingSafeEqual(a, b)) return { valid: true, step }
  }
  return { valid: false }
}
