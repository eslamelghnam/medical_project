import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAuthContext } from '../../src/auth/context.js'
import { bootstrapPlatformOwner } from '../../src/db/bootstrapOwner.js'
import { generateTotpCode } from '../../src/lib/totp.js'
import { createPaymentProviderRegistry } from '../../src/payments/registry.js'
import type { ProviderEvent } from '../../src/payments/provider.js'
import { createBillingService } from '../../src/services/billing.js'
import { syntheticPassword, testEnv } from '../config.js'
import {
  buildTestApp,
  CookieJar,
  createPasswordUser,
  createTenant,
  getJson,
  postJson,
} from './helpers.js'
import { startTestDatabase, type TestDatabase } from './pg.js'

const env = testEnv()
const ownerIdentifier = 'billing.owner@synthetic.example'
const ownerPassword = 'Billing-Owner-2026!'
const tenantOwnerIdentifier = 'billing.tenant@synthetic.example'

let db: TestDatabase
let app: FastifyInstance
let ownerJar: CookieJar
let tenantJar: CookieJar
let planId: string
let tenantAId: string
let tenantBId: string
let expiredTenantId: string
let subscriptionAId: string
let subscriptionBId: string
let invoiceAId: string
let invoiceBId: string

type JsonObject = Record<string, unknown>

function body(response: Awaited<ReturnType<FastifyInstance['inject']>>): JsonObject {
  return response.json() as JsonObject
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`Expected string for ${field}`)
  return value
}

function number(value: unknown, field: string): number {
  if (typeof value !== 'number') throw new Error(`Expected number for ${field}`)
  return value
}

async function insertSubscription(tenantId: string, expiresAt: string): Promise<string> {
  const result = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, starts_at, expires_at, reason)
     VALUES ($1, $2, 'active', $3::timestamptz - interval '30 days', $3, 'Synthetic Phase 9 subscription')
     RETURNING subscription_id::text AS id`,
    [tenantId, planId, expiresAt],
  )
  return result.rows[0]!.id
}

async function loginWithMfa(jar: CookieJar, identifier: string, password: string): Promise<void> {
  const login = await postJson(app, jar, '/api/v1/auth/login', { identifier, password })
  expect(login.statusCode).toBe(200)
  const enrollment = await postJson(app, jar, '/api/v1/auth/mfa/totp/enroll', {})
  expect(enrollment.statusCode).toBe(200)
  const activated = await postJson(app, jar, '/api/v1/auth/mfa/totp/activate', {
    code: generateTotpCode(text(body(enrollment).secret, 'secret')),
  })
  expect(activated.statusCode).toBe(200)
}

beforeAll(async () => {
  db = await startTestDatabase()
  app = await buildTestApp(db.pools, { LOGIN_MAX_ATTEMPTS: 20 })
  ownerJar = new CookieJar()
  tenantJar = new CookieJar()

  await bootstrapPlatformOwner(db.pools.migration, env, {
    fullName: 'Synthetic Billing Owner',
    identifier: ownerIdentifier,
    password: ownerPassword,
    reason: 'Synthetic approved platform bootstrap',
  })
  await loginWithMfa(ownerJar, ownerIdentifier, ownerPassword)

  const plan = await db.pools.migration.query<{ id: string }>(
    `INSERT INTO subscription_plans (code, name, billing_interval, price_minor, currency_code, status)
     VALUES ($1, $2, 'monthly', 9900, 'EGP', 'active') RETURNING plan_id::text AS id`,
    [`phase9-billing-${Date.now()}`, 'Synthetic Phase 9 plan'],
  )
  planId = plan.rows[0]!.id

  tenantAId = await createTenant(db.pools, `phase9-billing-a-${Date.now()}`)
  tenantBId = await createTenant(db.pools, `phase9-billing-b-${Date.now()}`)
  expiredTenantId = await createTenant(db.pools, `phase9-billing-expired-${Date.now()}`)
  subscriptionAId = await insertSubscription(
    tenantAId,
    new Date(Date.now() + 30 * 86_400_000).toISOString(),
  )
  subscriptionBId = await insertSubscription(
    tenantBId,
    new Date(Date.now() + 30 * 86_400_000).toISOString(),
  )
  await insertSubscription(expiredTenantId, new Date(Date.now() - 86_400_000).toISOString())

  await createPasswordUser(db.pools, {
    identifier: tenantOwnerIdentifier,
    password: syntheticPassword,
    fullName: 'Synthetic Tenant Billing Owner',
    roleName: 'tenant_owner',
    tenantId: tenantAId,
  })
  await loginWithMfa(tenantJar, tenantOwnerIdentifier, syntheticPassword)
  const selected = await postJson(app, tenantJar, '/api/v1/auth/tenant', { tenantId: tenantAId })
  expect(selected.statusCode).toBe(200)
})

afterAll(async () => {
  if (app) await app.close()
  if (db) await db.stop()
})

describe('Phase 9 provider-neutral billing', () => {
  it('rejects unauthenticated access, mass assignment and tenant-scoped writes', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/billing/invoices' })
    expect(anonymous.statusCode).toBe(401)

    const tenantWrite = await postJson(app, tenantJar, '/api/v1/billing/invoices', {
      subscriptionId: subscriptionAId,
    })
    expect(tenantWrite.statusCode).toBe(403)
    expect(tenantWrite.json().code).toBe('PLATFORM_FORBIDDEN')

    const forged = await postJson(app, ownerJar, '/api/v1/billing/invoices', {
      subscriptionId: subscriptionAId,
      amountMinor: 1,
    })
    expect(forged.statusCode).toBe(400)
    expect(forged.json().code).toBe('VALIDATION_ERROR')
  })

  it('lets the owner issue invoices and tenants read only their own', async () => {
    const createdA = await postJson(app, ownerJar, '/api/v1/billing/invoices', {
      subscriptionId: subscriptionAId,
    })
    expect(createdA.statusCode).toBe(201)
    invoiceAId = text((body(createdA).invoice as JsonObject).id, 'invoice A id')

    const createdB = await postJson(app, ownerJar, '/api/v1/billing/invoices', {
      subscriptionId: subscriptionBId,
    })
    expect(createdB.statusCode).toBe(201)
    invoiceBId = text((body(createdB).invoice as JsonObject).id, 'invoice B id')

    const duplicate = await postJson(app, ownerJar, '/api/v1/billing/invoices', {
      subscriptionId: subscriptionAId,
    })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().code).toBe('INVOICE_PERIOD_EXISTS')

    const tenantList = await getJson(app, tenantJar, '/api/v1/billing/invoices')
    expect(tenantList.statusCode).toBe(200)
    expect(number(body(tenantList).total, 'tenant total')).toBe(1)

    const crossTenant = await getJson(app, tenantJar, `/api/v1/billing/invoices/${invoiceBId}`)
    expect(crossTenant.statusCode).toBe(404)

    const ownerList = await getJson(app, ownerJar, '/api/v1/billing/invoices?sort=amount&order=desc')
    expect(ownerList.statusCode).toBe(200)
    expect(number(body(ownerList).total, 'owner total')).toBe(2)
  })

  it('fails closed for checkout, refund and every webhook before D-19', async () => {
    const checkout = await postJson(app, ownerJar, `/api/v1/billing/invoices/${invoiceBId}/checkout`, {
      returnUrl: 'https://example.test/return',
      cancelUrl: 'https://example.test/cancel',
    })
    expect(checkout.statusCode).toBe(503)
    expect(checkout.json().code).toBe('PAYMENT_PROVIDER_NOT_CONFIGURED')

    const refund = await postJson(app, ownerJar, '/api/v1/billing/refunds', {
      invoiceId: invoiceAId,
      amountMinor: 100,
      reason: 'Synthetic refund request',
    })
    expect(refund.statusCode).toBe(409)

    const noneWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/webhooks/none',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ id: 'evt-1' }),
    })
    expect(noneWebhook.statusCode).toBe(503)
    expect(noneWebhook.json().code).toBe('PAYMENT_PROVIDER_NOT_CONFIGURED')

    const unknownWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/webhooks/unknown-provider',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ id: 'evt-2' }),
    })
    expect(unknownWebhook.statusCode).toBe(404)
    expect(unknownWebhook.json().code).toBe('PAYMENT_PROVIDER_UNKNOWN')

    const attempts = await db.pools.migration.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM payment_attempts',
    )
    expect(attempts.rows[0]?.count).toBe('0')
  })

  it('applies a verified event once, extends the subscription and queues a notice', async () => {
    const registry = createPaymentProviderRegistry({}, {
      synthetic: () => {
        throw new Error('Concrete provider factory must not be called before D-19')
      },
    })
    const service = createBillingService(createAuthContext(env, db.pools), registry)
    const payloadHash = createHash('sha256').update('synthetic-verified-event').digest('hex')
    const event: ProviderEvent = {
      providerCode: 'synthetic',
      providerEventId: 'evt-paid-1',
      eventType: 'payment.succeeded',
      internalStatus: 'paid',
      invoiceId: invoiceAId,
      providerPaymentRef: 'synthetic-payment-1',
      amountMinor: 9900,
      currencyCode: 'EGP',
    }

    const first = await service.processVerifiedEvent(event, payloadHash)
    expect(first.status).toBe('processed')
    const duplicate = await service.processVerifiedEvent(event, payloadHash)
    expect(duplicate.status).toBe('duplicate')

    const invoice = await getJson(app, ownerJar, `/api/v1/billing/invoices/${invoiceAId}`)
    expect(invoice.statusCode).toBe(200)
    expect(body(invoice).invoice).toMatchObject({ status: 'paid', providerPaymentRef: 'synthetic-payment-1' })
    const attempts = body(invoice).attempts as JsonObject[]
    expect(attempts).toHaveLength(1)
    expect(attempts[0]).toMatchObject({ status: 'succeeded' })

    const subscription = await db.pools.migration.query<{ status: string }>(
      'SELECT status FROM tenant_subscriptions WHERE subscription_id = $1',
      [subscriptionAId],
    )
    expect(subscription.rows[0]?.status).toBe('active')

    const outbox = await db.pools.migration.query<{ eventType: string; status: string }>(
      `SELECT event_type AS "eventType", status FROM billing_notification_outbox
        WHERE invoice_id = $1 AND event_type = 'invoice_paid'`,
      [invoiceAId],
    )
    expect(outbox.rows).toHaveLength(1)
    expect(outbox.rows[0]?.status).toBe('pending')

    const process = await postJson(app, ownerJar, '/api/v1/billing/notifications/process', {})
    expect(process.statusCode).toBe(200)
    expect(body(process)).toMatchObject({ delivered: 0, unavailable: true })
    const stillPending = await db.pools.migration.query<{ status: string }>(
      `SELECT status FROM billing_notification_outbox
        WHERE invoice_id = $1 AND event_type = 'invoice_paid'`,
      [invoiceAId],
    )
    expect(stillPending.rows[0]?.status).toBe('pending')
  })

  it('rejects a verified event with a tampered amount and keeps the invoice unchanged', async () => {
    const registry = createPaymentProviderRegistry({}, {
      synthetic: () => {
        throw new Error('Concrete provider factory must not be called before D-19')
      },
    })
    const service = createBillingService(createAuthContext(env, db.pools), registry)
    const result = await service.processVerifiedEvent(
      {
        providerCode: 'synthetic',
        providerEventId: 'evt-tampered',
        eventType: 'payment.succeeded',
        internalStatus: 'paid',
        invoiceId: invoiceBId,
        providerPaymentRef: 'synthetic-tampered-payment',
        amountMinor: 1,
        currencyCode: 'EGP',
      },
      createHash('sha256').update('tampered').digest('hex'),
    )
    expect(result).toMatchObject({ status: 'ignored', reason: 'amount_mismatch' })
    const invoice = await getJson(app, ownerJar, `/api/v1/billing/invoices/${invoiceBId}`)
    expect(body(invoice).invoice).toMatchObject({ status: 'open' })
  })

  it('records a verified refund and reports paid revenue net of refunds', async () => {
    const registry = createPaymentProviderRegistry({}, {
      synthetic: () => {
        throw new Error('Concrete provider factory must not be called before D-19')
      },
    })
    const service = createBillingService(createAuthContext(env, db.pools), registry)
    // A verified event may only settle a refund that was already requested
    // internally; it must never create a money-moving fact on its own.
    await db.pools.migration.query(
      `INSERT INTO billing_refunds (
         tenant_id, invoice_id, amount_minor, currency_code, status, reason,
         provider_code, provider_refund_ref, idempotency_key
       ) VALUES ($1, $2, 3000, 'EGP', 'requested', 'Synthetic verified refund request',
         'synthetic', 'synthetic-refund-1', 'synthetic-refund-idem-1')`,
      [tenantAId, invoiceAId],
    )
    const result = await service.processVerifiedEvent(
      {
        providerCode: 'synthetic',
        providerEventId: 'evt-refund-1',
        eventType: 'refund.succeeded',
        internalStatus: 'partially_refunded',
        invoiceId: invoiceAId,
        providerRefundRef: 'synthetic-refund-1',
        amountMinor: 3000,
        currencyCode: 'EGP',
      },
      createHash('sha256').update('refund-event').digest('hex'),
    )
    expect(result.status).toBe('processed')

    const revenue = await getJson(app, ownerJar, '/api/v1/billing/revenue')
    expect(revenue.statusCode).toBe(200)
    const rows = body(revenue) as unknown as JsonObject[]
    const egp = rows.find((row) => row.currencyCode === 'EGP')
    expect(egp).toBeDefined()
    expect(egp).toMatchObject({ grossMinor: 9900, refundedMinor: 3000, netMinor: 6900 })
  })

  it('keeps a cancelled subscription cancelled after a verified payment', async () => {
    const cancelled = await postJson(app, ownerJar, `/api/v1/billing/subscriptions/${subscriptionBId}/transition`, {
      status: 'cancelled',
      reason: 'Synthetic cancellation before payment',
    })
    expect(cancelled.statusCode).toBe(200)

    const invoice = await db.pools.migration.query<{ amountMinor: string; currencyCode: string }>(
      `SELECT amount_minor::text AS "amountMinor", btrim(currency_code) AS "currencyCode"
         FROM billing_invoices WHERE invoice_id = $1`,
      [invoiceBId],
    )
    const registry = createPaymentProviderRegistry({}, {
      synthetic: () => {
        throw new Error('Concrete provider factory must not be called before D-19')
      },
    })
    const service = createBillingService(createAuthContext(env, db.pools), registry)
    const result = await service.processVerifiedEvent(
      {
        providerCode: 'synthetic',
        providerEventId: 'evt-cancelled-payment',
        eventType: 'payment.succeeded',
        internalStatus: 'paid',
        invoiceId: invoiceBId,
        providerPaymentRef: 'synthetic-cancelled-payment',
        amountMinor: Number(invoice.rows[0]!.amountMinor),
        currencyCode: invoice.rows[0]!.currencyCode,
      },
      createHash('sha256').update('cancelled-payment').digest('hex'),
    )
    expect(result.status).toBe('processed')

    const subscription = await db.pools.migration.query<{ status: string }>(
      'SELECT status FROM tenant_subscriptions WHERE subscription_id = $1',
      [subscriptionBId],
    )
    expect(subscription.rows[0]?.status).toBe('cancelled')
    const paidNotice = await db.pools.migration.query(
      `SELECT 1 FROM billing_notification_outbox
        WHERE invoice_id = $1 AND event_type = 'invoice_paid'`,
      [invoiceBId],
    )
    expect(paidNotice.rowCount).toBe(0)
    const reviewAudit = await db.pools.migration.query(
      `SELECT 1 FROM platform_audit_logs
        WHERE action = 'billing.webhook.payment_on_cancelled_subscription' AND target_id = $1`,
      [invoiceBId],
    )
    expect(reviewAudit.rowCount).toBe(1)
  })

  it('serializes concurrent refunds so the paid-invoice cap cannot be exceeded', async () => {
    const attempt = async (idempotencyKey: string): Promise<'settled' | 'rejected'> => {
      const client = await db.pools.migration.connect()
      try {
        await client.query('BEGIN')
        await client.query(
          `INSERT INTO billing_refunds (
             tenant_id, invoice_id, amount_minor, currency_code, status, reason,
             provider_code, provider_refund_ref, idempotency_key, processed_at
           ) VALUES ($1, $2, 4000, 'EGP', 'succeeded', 'Synthetic concurrent refund',
             'synthetic', $3, $3, now())`,
          [tenantAId, invoiceAId, idempotencyKey],
        )
        await client.query('COMMIT')
        return 'settled'
      } catch {
        await client.query('ROLLBACK')
        return 'rejected'
      } finally {
        client.release()
      }
    }
    const results = await Promise.all([attempt('synthetic-race-a'), attempt('synthetic-race-b')])
    expect(results.filter((result) => result === 'settled')).toHaveLength(1)
    expect(results.filter((result) => result === 'rejected')).toHaveLength(1)

    const refunds = await db.pools.migration.query<{ total: string }>(
      `SELECT COALESCE(sum(amount_minor), 0)::text AS total
         FROM billing_refunds WHERE invoice_id = $1 AND status = 'succeeded'`,
      [invoiceAId],
    )
    expect(Number(refunds.rows[0]!.total)).toBeLessThanOrEqual(9900)
  })

  it('expires overdue subscriptions through the owner job and queues a notice', async () => {
    const result = await postJson(app, ownerJar, '/api/v1/billing/subscriptions/expire', {})
    expect(result.statusCode).toBe(200)
    expect(number(body(result).expired, 'expired count')).toBeGreaterThanOrEqual(1)

    const outbox = await db.pools.migration.query<{ eventType: string }>(
      `SELECT event_type AS "eventType" FROM billing_notification_outbox
        WHERE event_type = 'subscription_expired' AND tenant_id = $1`,
      [expiredTenantId],
    )
    expect(outbox.rows.length).toBeGreaterThanOrEqual(1)
  })

  it('shows provider-neutral summary state to tenants', async () => {
    const summary = await getJson(app, tenantJar, '/api/v1/billing/summary')
    expect(summary.statusCode).toBe(200)
    expect(body(summary)).toMatchObject({ scope: 'tenant', providerConfigured: false, providerCode: 'none' })
    expect(body(summary).subscription).toMatchObject({ status: 'active', currencyCode: 'EGP' })
  })
})
