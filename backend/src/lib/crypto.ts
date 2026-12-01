import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export function hmacHex(pepper: string, value: string): string {
  return createHmac('sha256', pepper).update(value).digest('hex')
}

export function randomToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url')
}

export function tokenHash(token: string, pepper: string): string {
  return hmacHex(pepper, token)
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function encryptSecret(plaintext: string, keyBase64: string): string {
  const key = Buffer.from(keyBase64, 'base64')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.')
}

export function decryptSecret(payload: string, keyBase64: string): string {
  const [ivPart, tagPart, cipherPart] = payload.split('.')
  if (!ivPart || !tagPart || !cipherPart) {
    throw new Error('Invalid encrypted secret payload')
  }
  const key = Buffer.from(keyBase64, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(cipherPart, 'base64url')), decipher.final()]).toString('utf8')
}

export function signCsrfToken(token: string, pepper: string): string {
  return `${token}.${hmacHex(pepper, token)}`
}

export function verifyCsrfToken(value: string, pepper: string): boolean {
  const separator = value.lastIndexOf('.')
  if (separator <= 0) return false
  const token = value.slice(0, separator)
  const signature = value.slice(separator + 1)
  return safeEqual(signature, hmacHex(pepper, token))
}

export function hashIp(ip: string, pepper: string): string {
  return hmacHex(pepper, `ip:${ip}`)
}

export function hashUserAgent(userAgent: string, pepper: string): string {
  return hmacHex(pepper, `ua:${userAgent}`)
}

export function normalizeIdentifier(raw: string): string {
  const trimmed = raw.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return trimmed.toLowerCase()
  const digits = trimmed.replace(/\D/g, '')
  if (digits.startsWith('966') && digits.length === 12) return `+${digits}`
  if (digits.startsWith('05') && digits.length === 10) return `+966${digits.slice(1)}`
  return digits
}
