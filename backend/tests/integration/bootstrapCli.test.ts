import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { runBootstrapCli, type BootstrapCliIo } from '../../src/cli/bootstrapOwner.js'
import { testEnv, syntheticPassword } from '../config.js'
import { CookieJar, buildTestApp, getJson, postJson } from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'

const ownerName = 'Synthetic Platform Owner'
const ownerEmail = 'owner@synthetic.example'
const reason = 'approved synthetic bootstrap for integration tests'

function cliIo(): BootstrapCliIo & { written: string[] } {
  const prompts = [ownerName, ownerEmail, reason]
  const secrets = [syntheticPassword, syntheticPassword]
  const written: string[] = []
  return {
    written,
    prompt: async () => prompts.shift() ?? '',
    readSecret: async () => secrets.shift() ?? '',
    write: (message) => written.push(message),
  }
}

describe('Platform Owner bootstrap CLI', () => {
  let db: TestDatabase
  let app: FastifyInstance

  beforeAll(async () => {
    db = await startTestDatabase()
    app = await buildTestApp(db.pools)
  })

  afterAll(async () => {
    await app.close()
    await db.stop()
  })

  it('creates a login-capable owner without printing or reusing secrets', async () => {
    const io = cliIo()
    const result = await runBootstrapCli(testEnv(), db.pools.platform, io)

    expect(result.userId).toMatch(/^[0-9a-f-]{36}$/)
    expect(io.written.join('\n')).toContain(`userId=${result.userId}`)
    expect(io.written.join('\n')).not.toContain(syntheticPassword)

    const jar = new CookieJar()
    const login = await postJson(app, jar, '/api/v1/auth/login', {
      identifier: ownerEmail,
      password: syntheticPassword,
    })
    expect(login.statusCode).toBe(200)
    expect(login.json()).toMatchObject({ status: 'ok', scope: 'platform', landing: 'owner' })

    const me = await getJson(app, jar, '/api/v1/auth/me')
    expect(me.statusCode).toBe(200)
    expect(me.json()).toMatchObject({
      scope: 'platform',
      user: { fullName: ownerName },
      mfa: { enabled: false, enrollmentRequired: true },
    })

    await expect(runBootstrapCli(testEnv(), db.pools.platform, cliIo())).rejects.toThrow('one-time only')
  })
})
