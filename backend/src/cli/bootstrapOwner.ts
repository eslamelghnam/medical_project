import { pathToFileURL } from 'node:url'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import type { Pool } from 'pg'
import { loadEnv, type Env } from '../config/env.js'
import { BootstrapError, bootstrapPlatformOwner } from '../db/bootstrapOwner.js'

export type BootstrapCliIo = {
  prompt: (label: string) => Promise<string>
  readSecret: (label: string) => Promise<string>
  write: (message: string) => void
}

function defaultIo(): BootstrapCliIo {
  const readline = createInterface({ input: stdin, output: stdout })
  return {
    prompt: async (label) => {
      const answer = await readline.question(label)
      return answer.trim()
    },
    readSecret: async (label) => {
      readline.close()
      if (!stdin.isTTY) {
        throw new BootstrapError('An interactive TTY is required to enter the bootstrap password securely.')
      }
      stdout.write(label)
      return new Promise<string>((resolve, reject) => {
        stdin.setRawMode(true)
        stdin.resume()
        stdin.setEncoding('utf8')
        let value = ''
        const finish = (error?: Error) => {
          stdin.removeListener('data', onData)
          stdin.setRawMode(false)
          stdin.pause()
          stdout.write('\n')
          if (error) reject(error)
          else resolve(value)
        }
        const onData = (chunk: string) => {
          if (chunk === '\r' || chunk === '\n') finish()
          else if (chunk === '\u0003') finish(new BootstrapError('Bootstrap cancelled.'))
          else if (chunk === '\u007f' || chunk === '\b') value = value.slice(0, -1)
          else value += chunk
        }
        stdin.on('data', onData)
      })
    },
    write: (message) => stdout.write(`${message}\n`),
  }
}

export async function runBootstrapCli(env: Env, pool: Pool, io: BootstrapCliIo = defaultIo()) {
  io.write('One-time Platform Owner bootstrap. No credentials are printed or stored in shell history.')
  const fullName = await io.prompt('Full name: ')
  const identifier = await io.prompt('Email or +9665XXXXXXXX: ')
  const reason = await io.prompt('Approved bootstrap reason: ')
  const password = await io.readSecret('Password (input hidden): ')
  const confirmation = await io.readSecret('Confirm password (input hidden): ')
  if (password !== confirmation) throw new BootstrapError('Passwords do not match.')
  if (!password) throw new BootstrapError('A password is required.')

  const result = await bootstrapPlatformOwner(pool, env, {
    fullName,
    identifier,
    password,
    reason,
  })
  io.write(`Platform Owner created: userId=${result.userId}, platformAdminId=${result.platformAdminId}`)
  io.write('MFA enrollment is required before platform privileges become available.')
  return result
}

async function main() {
  const env = loadEnv()
  const { Pool } = await import('pg')
  const pool = new Pool({ connectionString: env.PLATFORM_DATABASE_URL, max: 2 })
  try {
    await runBootstrapCli(env, pool)
  } finally {
    await pool.end()
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  main().catch((error: unknown) => {
    stdout.write(`Bootstrap failed: ${error instanceof Error ? error.message : 'unknown error'}\n`)
    process.exitCode = 1
  })
}
