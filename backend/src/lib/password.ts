import { Algorithm, hash, parseOptions, verify } from '@node-rs/argon2'
import { z } from 'zod'

export const passwordPolicy = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[0-9]/, 'Password must include a digit')
  .regex(/[^A-Za-z0-9]/, 'Password must include a symbol')

export type Argon2Config = {
  ARGON2_MEMORY_KIB: number
  ARGON2_TIME_COST: number
  ARGON2_PARALLELISM: number
}

export async function hashPassword(password: string, config: Argon2Config): Promise<string> {
  const checked = passwordPolicy.parse(password)
  return hash(checked, {
    algorithm: Algorithm.Argon2id,
    memoryCost: config.ARGON2_MEMORY_KIB,
    timeCost: config.ARGON2_TIME_COST,
    parallelism: config.ARGON2_PARALLELISM,
  })
}

export async function verifyPassword(encodedHash: string, password: string): Promise<boolean> {
  if (password.length === 0 || password.length > 128) return false
  const valid = await verify(encodedHash, password)
  if (!valid) return false
  return parseOptions(encodedHash).algorithm === Algorithm.Argon2id
}
