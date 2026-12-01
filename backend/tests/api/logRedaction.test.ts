import { Writable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../src/app.js'
import { testEnv } from '../config.js'

class LogCapture extends Writable {
  private readonly chunks: string[] = []

  override _write(
    chunk: Buffer | string,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'))
    callback()
  }

  text(): string {
    return this.chunks.join('')
  }
}

const apps: FastifyInstance[] = []

async function makeApp(capture: LogCapture, checkDependencies: () => Promise<{ database: 'ok' | 'unavailable' }> = async () => ({ database: 'ok' })): Promise<FastifyInstance> {
  const app = await buildApp({
    config: testEnv({ LOG_LEVEL: 'info' }),
    checkDependencies,
    loggerStream: capture,
  })
  apps.push(app)
  return app
}

afterEach(async () => {
  while (apps.length) await apps.pop()?.close()
})

describe('log redaction fixture', () => {
  it('redacts credentials, OTP codes and PHI identifiers from structured logs', async () => {
    const capture = new LogCapture()
    const app = await makeApp(capture)

    app.log.info(
      {
        body: {
          password: 'SECRET_PASSWORD',
          otp: 'SECRET_OTP',
          code: 'SECRET_CODE',
          nationalId: 'SECRET_NATIONAL_ID',
          rawBody: 'SECRET_RAW_BODY',
          signature: 'SECRET_SIGNATURE',
        },
        req: {
          headers: {
            cookie: 'SECRET_COOKIE',
            authorization: 'SECRET_AUTHORIZATION',
            'x-csrf-token': 'SECRET_CSRF',
          },
        },
      },
      'log_redaction_fixture',
    )

    const logs = capture.text()
    expect(logs).toContain('log_redaction_fixture')
    for (const secret of [
      'SECRET_PASSWORD',
      'SECRET_OTP',
      'SECRET_CODE',
      'SECRET_NATIONAL_ID',
      'SECRET_RAW_BODY',
      'SECRET_SIGNATURE',
      'SECRET_COOKIE',
      'SECRET_AUTHORIZATION',
      'SECRET_CSRF',
    ]) {
      expect(logs, `${secret} leaked into logs`).not.toContain(secret)
    }
  })

  it('does not log or expose the raw error message from a failed dependency check', async () => {
    const capture = new LogCapture()
    const app = await makeApp(capture, async () => {
      throw new Error('SECRET_RAW_ERROR_MESSAGE')
    })

    const response = await app.inject({ method: 'GET', url: '/api/v1/ready' })
    expect(response.statusCode).toBe(500)
    const body = response.json() as { code: string; message: string }
    expect(body.code).toBe('INTERNAL_ERROR')
    expect(body.message).not.toContain('SECRET_RAW_ERROR_MESSAGE')

    const logs = capture.text()
    expect(logs).toContain('unhandled_request_error')
    expect(logs).not.toContain('SECRET_RAW_ERROR_MESSAGE')
  })
})
