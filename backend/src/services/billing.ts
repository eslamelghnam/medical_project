import { createHash } from 'node:crypto'
import type { Pool, PoolClient, QueryResultRow } from 'pg'
import type { AuthenticatedUser, AuthContext } from '../auth/context.js'
import { insertPlatformAudit } from '../auth/store.js'
import { randomToken } from '../lib/crypto.js'
import { AppError } from '../lib/errors.js'
import {
  createPaymentProviderRegistry,
  type PaymentProviderRegistry,
} from '../payments/registry.js'
import type { ProviderEvent } from '../payments/provider.js'
import type {
  BillingListQuery,
  CheckoutInput,
  CreateInvoiceInput,
  RefundInput,
  RevenueQuery,
  TransitionSubscriptionInput,
} from '../schemas/billing.js'
import { effectiveSubscriptionStatus, subscriptionTransitions } from './platform.js'

type Queryable = Pool | PoolClient

type InvoiceRow = {
  invoiceId: string
  tenantId: string
  subscriptionId: string
  planId: string
  planName: string | null
  tenantName: string | null
  invoiceNo: string
  status: string
  currencyCode: string
  amountMinor: string | number
  periodStart: Date
  periodEnd: Date
  issuedAt: Date
  dueAt: Date | null
  paidAt: Date | null
  cancelledAt: Date | null
  cancellationReason: string | null
  providerCode: string | null
  providerPaymentRef: string | null
  notes: string | null
  createdAt: Date
  refundedMinor: string | number
  attemptCount: string | number
  total?: string
}

type SubscriptionBillingRow = {
  subscriptionId: string
  tenantId: string
  tenantName: string | null
  planId: string
  planName: string
  planCode: string
  billingInterval: string
  planStatus: string
  priceMinor: string | number
  currencyCode: string
  status: string
  startsAt: Date
  expiresAt: Date
  reason: string | null
}

type AttemptRow = {
  attemptId: string
  attemptNo: number
  status: string
  providerCode: string
  providerPaymentRef: string | null
  failureCode: string | null
  attemptedAt: Date
  completedAt: Date | null
}

type RefundRow = {
  refundId: string
  invoiceId: string
  amountMinor: string | number
  currencyCode: string
  status: string
  reason: string
  providerCode: string
  providerRefundRef: string | null
  requestedAt: Date
  processedAt: Date | null
}

type VerifiedEventResult =
  | { status: 'processed'; invoiceId: string }
  | { status: 'duplicate'; invoiceId: string | null }
  | { status: 'ignored'; invoiceId: string | null; reason: string }

function fail(status: number, code: string, message: string): never {
  throw new AppError({ status, code, message })
}

async function one<T extends QueryResultRow>(db: Queryable, text: string, params: unknown[] = []): Promise<T | null> {
  const result = await db.query<T>(text, params)
  return result.rows[0] ?? null
}

async function many<T extends QueryResultRow>(db: Queryable, text: string, params: unknown[] = []): Promise<T[]> {
  const result = await db.query<T>(text, params)
  return result.rows
}

function iso(value: Date | string | null): string | null {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function num(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  return typeof value === 'number' ? value : Number(value)
}

/** A date-only `to` filter must include the whole day, not only midnight. */
function exclusiveUpperBound(value: string): Date {
  const parsed = new Date(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(parsed.getTime() + 86_400_000) : parsed
}

function adminId(auth: AuthenticatedUser): string {
  if (!auth.platformAdmin) fail(403, 'PLATFORM_FORBIDDEN', 'هذه الصلاحية مخصصة لمالك المنصة فقط.')
  return auth.platformAdmin.platformAdminId
}

function tenantIdFor(auth: AuthenticatedUser): string {
  const tenantId = auth.session.activeTenantId
  if (!tenantId) fail(409, 'TENANT_NOT_SELECTED', 'يرجى اختيار العيادة أولاً.')
  return tenantId
}

function intervalDays(interval: string): number {
  return interval === 'yearly' ? 365 : 30
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000)
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === '23505'
}

async function withTransaction<T>(db: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

function invoiceDto(row: InvoiceRow) {
  return {
    id: row.invoiceId,
    invoiceNo: row.invoiceNo,
    tenantId: row.tenantId,
    tenantName: row.tenantName,
    subscriptionId: row.subscriptionId,
    planId: row.planId,
    planName: row.planName,
    status: row.status,
    currencyCode: row.currencyCode,
    amountMinor: num(row.amountMinor),
    refundedMinor: num(row.refundedMinor),
    attemptCount: num(row.attemptCount),
    periodStart: iso(row.periodStart),
    periodEnd: iso(row.periodEnd),
    issuedAt: iso(row.issuedAt),
    dueAt: iso(row.dueAt),
    paidAt: iso(row.paidAt),
    cancelledAt: iso(row.cancelledAt),
    cancellationReason: row.cancellationReason,
    providerCode: row.providerCode,
    providerPaymentRef: row.providerPaymentRef,
    notes: row.notes,
    createdAt: iso(row.createdAt),
  }
}

function attemptDto(row: AttemptRow) {
  return {
    id: row.attemptId,
    attemptNo: row.attemptNo,
    status: row.status,
    providerCode: row.providerCode,
    providerPaymentRef: row.providerPaymentRef,
    failureCode: row.failureCode,
    attemptedAt: iso(row.attemptedAt),
    completedAt: iso(row.completedAt),
  }
}

function refundDto(row: RefundRow) {
  return {
    id: row.refundId,
    invoiceId: row.invoiceId,
    amountMinor: num(row.amountMinor),
    currencyCode: row.currencyCode,
    status: row.status,
    reason: row.reason,
    providerCode: row.providerCode,
    providerRefundRef: row.providerRefundRef,
    requestedAt: iso(row.requestedAt),
    processedAt: iso(row.processedAt),
  }
}

const invoiceSelect = `
  SELECT i.invoice_id AS "invoiceId", i.tenant_id AS "tenantId", i.subscription_id AS "subscriptionId",
         i.plan_id AS "planId", p.name AS "planName", t.display_name AS "tenantName",
         i.invoice_no AS "invoiceNo", i.status, i.currency_code AS "currencyCode",
         i.amount_minor AS "amountMinor", i.period_start AS "periodStart", i.period_end AS "periodEnd",
         i.issued_at AS "issuedAt", i.due_at AS "dueAt", i.paid_at AS "paidAt",
         i.cancelled_at AS "cancelledAt", i.cancellation_reason AS "cancellationReason",
         i.provider_code AS "providerCode", i.provider_payment_ref AS "providerPaymentRef",
         i.notes, i.created_at AS "createdAt",
         COALESCE((SELECT sum(r.amount_minor) FROM billing_refunds r
                    WHERE r.invoice_id = i.invoice_id AND r.status = 'succeeded'), 0) AS "refundedMinor",
         (SELECT count(*) FROM payment_attempts a WHERE a.invoice_id = i.invoice_id) AS "attemptCount"
    FROM billing_invoices i
    JOIN subscription_plans p ON p.plan_id = i.plan_id
    JOIN tenants t ON t.tenant_id = i.tenant_id
`

export function createBillingService(
  context: AuthContext,
  registry: PaymentProviderRegistry = createPaymentProviderRegistry(),
) {
  const { pools } = context

  function buildInvoiceScope(auth: AuthenticatedUser, requestedTenantId?: string) {
    const params: unknown[] = []
    const conditions: string[] = []
    const push = (value: unknown): string => {
      params.push(value)
      return `$${params.length}`
    }
    if (auth.platformAdmin) {
      if (requestedTenantId) conditions.push(`i.tenant_id = ${push(requestedTenantId)}`)
    } else {
      conditions.push(`i.tenant_id = ${push(tenantIdFor(auth))}`)
    }
    return { conditions, params, push }
  }

  async function loadInvoice(auth: AuthenticatedUser, invoiceId: string): Promise<InvoiceRow> {
    const { conditions, params, push } = buildInvoiceScope(auth)
    conditions.push(`i.invoice_id = ${push(invoiceId)}`)
    const row = await one<InvoiceRow>(pools.platform, `${invoiceSelect} WHERE ${conditions.join(' AND ')}`, params)
    if (!row) fail(404, 'INVOICE_NOT_FOUND', 'الفاتورة غير موجودة.')
    return row
  }

  async function listInvoices(auth: AuthenticatedUser, query: BillingListQuery) {
    const { conditions, params, push } = buildInvoiceScope(auth, query.tenantId)
    if (query.status) conditions.push(`i.status = ${push(query.status)}`)
    if (query.currencyCode) conditions.push(`i.currency_code = ${push(query.currencyCode)}`)
    if (query.from) conditions.push(`i.issued_at >= ${push(new Date(query.from))}`)
    if (query.to) conditions.push(`i.issued_at <= ${push(new Date(query.to))}`)

    const sortColumns = {
      issued: 'i.issued_at',
      amount: 'i.amount_minor',
      status: 'i.status',
    } as const
    const direction = query.order === 'asc' ? 'ASC' : 'DESC'
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const total = await one<{ total: string }>(
      pools.platform,
      `SELECT count(*)::text AS total FROM billing_invoices i ${whereSql}`,
      params,
    )
    const rows = await many<InvoiceRow>(
      pools.platform,
      `${invoiceSelect} ${whereSql} ORDER BY ${sortColumns[query.sort]} ${direction}, i.invoice_id DESC
       LIMIT ${push(query.pageSize)} OFFSET ${push((query.page - 1) * query.pageSize)}`,
      params,
    )
    return {
      items: rows.map(invoiceDto),
      total: num(total?.total),
      page: query.page,
      pageSize: query.pageSize,
    }
  }

  async function getInvoice(auth: AuthenticatedUser, invoiceId: string) {
    const invoice = invoiceDto(await loadInvoice(auth, invoiceId))
    const attempts = await many<AttemptRow>(
      pools.platform,
      `SELECT attempt_id AS "attemptId", attempt_no AS "attemptNo", status,
              provider_code AS "providerCode", provider_payment_ref AS "providerPaymentRef",
              failure_code AS "failureCode", attempted_at AS "attemptedAt", completed_at AS "completedAt"
         FROM payment_attempts WHERE invoice_id = $1 ORDER BY attempt_no ASC`,
      [invoiceId],
    )
    const refunds = await many<RefundRow>(
      pools.platform,
      `SELECT refund_id AS "refundId", invoice_id AS "invoiceId", amount_minor AS "amountMinor",
              currency_code AS "currencyCode", status, reason, provider_code AS "providerCode",
              provider_refund_ref AS "providerRefundRef", requested_at AS "requestedAt",
              processed_at AS "processedAt"
         FROM billing_refunds WHERE invoice_id = $1 ORDER BY requested_at ASC`,
      [invoiceId],
    )
    return { invoice, attempts: attempts.map(attemptDto), refunds: refunds.map(refundDto) }
  }

  async function loadSubscription(subscriptionId: string): Promise<SubscriptionBillingRow> {
    const row = await one<SubscriptionBillingRow>(
      pools.platform,
      `SELECT s.subscription_id AS "subscriptionId", s.tenant_id AS "tenantId",
              t.display_name AS "tenantName", s.plan_id AS "planId", p.name AS "planName",
              p.code AS "planCode", p.billing_interval AS "billingInterval", p.status AS "planStatus",
              p.price_minor AS "priceMinor", p.currency_code AS "currencyCode",
              s.status, s.starts_at AS "startsAt", s.expires_at AS "expiresAt", s.reason
         FROM tenant_subscriptions s
         JOIN subscription_plans p ON p.plan_id = s.plan_id
         JOIN tenants t ON t.tenant_id = s.tenant_id
        WHERE s.subscription_id = $1`,
      [subscriptionId],
    )
    if (!row) fail(404, 'SUBSCRIPTION_NOT_FOUND', 'الاشتراك غير موجود.')
    return row
  }

  async function createOutbox(
    db: Queryable,
    input: {
      tenantId: string
      invoiceId?: string | null
      subscriptionId?: string | null
      eventType: 'subscription_expiring' | 'subscription_expired' | 'invoice_paid' | 'invoice_failed' | 'refund_succeeded'
      dedupeKey: string
      payload: Record<string, unknown>
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO billing_notification_outbox
         (tenant_id, invoice_id, subscription_id, event_type, payload_json, dedupe_key)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)
       ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`,
      [
        input.tenantId,
        input.invoiceId ?? null,
        input.subscriptionId ?? null,
        input.eventType,
        JSON.stringify(input.payload),
        input.dedupeKey,
      ],
    )
  }

  async function writeSubscriptionHistory(
    db: Queryable,
    input: {
      subscriptionId: string
      tenantId: string
      planId: string
      action: string
      fromStatus: string
      toStatus: string
      reason: string
      actorAdminId?: string | null
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO subscription_history
         (subscription_id, tenant_id, plan_id, action, from_status, to_status, reason, actor_admin_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        input.subscriptionId,
        input.tenantId,
        input.planId,
        input.action,
        input.fromStatus,
        input.toStatus,
        input.reason,
        input.actorAdminId ?? null,
      ],
    )
  }

  async function createInvoice(auth: AuthenticatedUser, input: CreateInvoiceInput) {
    const actorId = adminId(auth)
    const subscription = await loadSubscription(input.subscriptionId)
    if (subscription.planStatus !== 'active') {
      fail(409, 'PLAN_NOT_ACTIVE', 'خطة الاشتراك غير متاحة لإصدار فاتورة.')
    }
    if (effectiveSubscriptionStatus(subscription) === 'cancelled') {
      fail(409, 'SUBSCRIPTION_CANCELLED', 'لا يمكن إصدار فاتورة لاشتراك ملغي.')
    }

    const currencyCode = input.currencyCode ?? subscription.currencyCode
    if (currencyCode !== subscription.currencyCode) {
      fail(400, 'CURRENCY_MISMATCH', 'عملة الفاتورة يجب أن تطابق عملة الخطة.')
    }
    const amountMinor = num(subscription.priceMinor)
    if (amountMinor <= 0) fail(409, 'PLAN_HAS_NO_PRICE', 'الخطة لا تحتوي سعراً صالحاً للفوترة.')

    // The billing period is server-owned. Client-supplied period overrides would
    // let a single verified payment buy an arbitrary future entitlement window.
    const periodStart = new Date(subscription.startsAt)
    const storedExpiry = new Date(subscription.expiresAt)
    const periodEnd =
      storedExpiry.getTime() > periodStart.getTime()
        ? storedExpiry
        : addDays(periodStart, intervalDays(subscription.billingInterval))
    if (periodEnd.getTime() <= periodStart.getTime()) {
      fail(409, 'INVALID_BILLING_PERIOD', 'نهاية الفترة المخزّنة غير صالحة للفوترة.')
    }
    const dueAt = addDays(periodStart, 7)
    const status = input.issue ? 'open' : 'draft'

    try {
      const created = await one<{ invoiceId: string }>(
        pools.platform,
        `INSERT INTO billing_invoices (
           tenant_id, subscription_id, plan_id, status, currency_code, amount_minor,
           period_start, period_end, due_at, notes, created_by_admin_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING invoice_id AS "invoiceId"`,
        [
          subscription.tenantId,
          subscription.subscriptionId,
          subscription.planId,
          status,
          currencyCode,
          amountMinor,
          periodStart,
          periodEnd,
          dueAt,
          input.notes ?? null,
          actorId,
        ],
      )
      if (!created) fail(500, 'INVOICE_CREATE_FAILED', 'تعذر إنشاء الفاتورة.')
      await insertPlatformAudit(pools.platform, {
        adminId: actorId,
        action: 'billing.invoice.created',
        targetType: 'billing_invoice',
        targetId: created.invoiceId,
        reason: input.notes ?? 'Invoice issued from subscription plan',
        afterJson: {
          subscriptionId: subscription.subscriptionId,
          amountMinor,
          currencyCode,
          status,
        },
      })
      return await getInvoice(auth, created.invoiceId)
    } catch (error) {
      if (isUniqueViolation(error)) {
        fail(409, 'INVOICE_PERIOD_EXISTS', 'توجد فاتورة بالفعل لهذه الفترة.')
      }
      throw error
    }
  }

  async function transitionSubscription(
    auth: AuthenticatedUser,
    subscriptionId: string,
    input: TransitionSubscriptionInput,
  ) {
    const actorId = adminId(auth)
    return withTransaction(pools.platform, async (client) => {
      const subscription = await loadSubscription(subscriptionId)
      const source = effectiveSubscriptionStatus(subscription)
      // Only the billing surface may reactivate an expired subscription, and
      // only against a verified paid invoice that belongs to this subscription.
      const ownerReinstatement = source === 'expired' && input.status === 'active'
      if (ownerReinstatement && !input.paidInvoiceId) {
        fail(409, 'PAID_INVOICE_REQUIRED', 'إعادة تفعيل اشتراك منتهٍ تتطلب فاتورة مدفوعة وموثّقة.')
      }
      if (input.paidInvoiceId && input.extendDays !== undefined) {
        fail(400, 'CONFLICTING_EXTENSION', 'لا يمكن الجمع بين فاتورة مدفوعة وتمديد يدوي.')
      }
      if (!ownerReinstatement && !subscriptionTransitions[source]?.includes(input.status)) {
        fail(409, 'SUBSCRIPTION_TRANSITION_DENIED', `لا يمكن نقل الاشتراك من ${source} إلى ${input.status}.`)
      }

      let expiresAt = subscription.expiresAt
      if (input.paidInvoiceId) {
        const paidInvoice = await one<{ periodEnd: Date }>(
          client,
          `SELECT period_end AS "periodEnd" FROM billing_invoices
            WHERE invoice_id = $1 AND subscription_id = $2 AND tenant_id = $3
              AND status IN ('paid', 'partially_refunded')`,
          [input.paidInvoiceId, subscriptionId, subscription.tenantId],
        )
        if (!paidInvoice || new Date(paidInvoice.periodEnd).getTime() <= Date.now()) {
          fail(409, 'PAID_INVOICE_INVALID', 'الفاتورة المدفوعة غير صالحة لإعادة تفعيل هذا الاشتراك.')
        }
        expiresAt = new Date(paidInvoice.periodEnd)
      } else if (input.status === 'active') {
        const now = Date.now()
        const overdue = new Date(expiresAt).getTime() <= now
        const days = input.extendDays ?? (overdue ? intervalDays(subscription.billingInterval) : 0)
        if (days > 0) expiresAt = addDays(new Date(Math.max(new Date(expiresAt).getTime(), now)), days)
      }

      try {
        await client.query(
          `UPDATE tenant_subscriptions SET status = $1, expires_at = $2, reason = $3, updated_at = now()
            WHERE subscription_id = $4`,
          [input.status, expiresAt, input.reason, subscriptionId],
        )
      } catch (error) {
        if (isUniqueViolation(error)) {
          fail(409, 'ACTIVE_SUBSCRIPTION_EXISTS', 'يوجد اشتراك نشط آخر لهذه العيادة.')
        }
        throw error
      }
      await writeSubscriptionHistory(client, {
        subscriptionId,
        tenantId: subscription.tenantId,
        planId: subscription.planId,
        action: 'owner_transition',
        fromStatus: source,
        toStatus: input.status,
        reason: input.reason,
        actorAdminId: actorId,
      })
      await insertPlatformAudit(client, {
        adminId: actorId,
        action: 'billing.subscription.transitioned',
        targetType: 'tenant_subscription',
        targetId: subscriptionId,
        reason: input.reason,
        beforeJson: { status: source, expiresAt: iso(subscription.expiresAt) },
        afterJson: { status: input.status, expiresAt: iso(expiresAt) },
      })
      if (input.status === 'expired') {
        await createOutbox(client, {
          tenantId: subscription.tenantId,
          subscriptionId,
          eventType: 'subscription_expired',
          dedupeKey: `subscription-expired:${subscriptionId}:${iso(subscription.expiresAt)}`,
          payload: { tenantId: subscription.tenantId, subscriptionId, status: 'expired' },
        })
      }
      const updated = await loadSubscription(subscriptionId)
      return {
        id: updated.subscriptionId,
        tenantId: updated.tenantId,
        tenantName: updated.tenantName,
        planId: updated.planId,
        planName: updated.planName,
        status: effectiveSubscriptionStatus(updated),
        storedStatus: updated.status,
        startsAt: iso(updated.startsAt),
        expiresAt: iso(updated.expiresAt),
        reason: updated.reason,
      }
    })
  }

  async function expireSubscriptions(auth: AuthenticatedUser) {
    const actorId = adminId(auth)
    return withTransaction(pools.platform, async (client) => {
      const due = await many<SubscriptionBillingRow>(
        client,
        `SELECT s.subscription_id AS "subscriptionId", s.tenant_id AS "tenantId",
                t.display_name AS "tenantName", s.plan_id AS "planId", p.name AS "planName",
                p.code AS "planCode", p.billing_interval AS "billingInterval", p.status AS "planStatus",
                p.price_minor AS "priceMinor", p.currency_code AS "currencyCode",
                s.status, s.starts_at AS "startsAt", s.expires_at AS "expiresAt", s.reason
           FROM tenant_subscriptions s
           JOIN subscription_plans p ON p.plan_id = s.plan_id
           JOIN tenants t ON t.tenant_id = s.tenant_id
          WHERE s.status IN ('trial', 'active', 'grace') AND s.expires_at <= now()`,
      )
      for (const subscription of due) {
        await client.query(
          `UPDATE tenant_subscriptions SET status = 'expired',
                  reason = 'Automatic expiry after expiration date', updated_at = now()
            WHERE subscription_id = $1 AND status IN ('trial', 'active', 'grace')`,
          [subscription.subscriptionId],
        )
        await writeSubscriptionHistory(client, {
          subscriptionId: subscription.subscriptionId,
          tenantId: subscription.tenantId,
          planId: subscription.planId,
          action: 'automatic_expiry',
          fromStatus: subscription.status,
          toStatus: 'expired',
          reason: 'Automatic expiry after expiration date',
        })
        await createOutbox(client, {
          tenantId: subscription.tenantId,
          subscriptionId: subscription.subscriptionId,
          eventType: 'subscription_expired',
          dedupeKey: `subscription-expired:${subscription.subscriptionId}:${iso(subscription.expiresAt)}`,
          payload: {
            tenantId: subscription.tenantId,
            subscriptionId: subscription.subscriptionId,
            status: 'expired',
          },
        })
        await insertPlatformAudit(client, {
          adminId: actorId,
          action: 'billing.subscription.expired',
          targetType: 'tenant_subscription',
          targetId: subscription.subscriptionId,
          reason: 'Automatic expiry after expiration date',
          beforeJson: { status: subscription.status, expiresAt: iso(subscription.expiresAt) },
          afterJson: { status: 'expired' },
        })
      }
      return { expired: due.length }
    })
  }

  async function generateRenewalInvoices(auth: AuthenticatedUser) {
    const actorId = adminId(auth)
    return withTransaction(pools.platform, async (client) => {
      const due = await many<SubscriptionBillingRow>(
        client,
        `SELECT s.subscription_id AS "subscriptionId", s.tenant_id AS "tenantId",
                t.display_name AS "tenantName", s.plan_id AS "planId", p.name AS "planName",
                p.code AS "planCode", p.billing_interval AS "billingInterval", p.status AS "planStatus",
                p.price_minor AS "priceMinor", p.currency_code AS "currencyCode",
                s.status, s.starts_at AS "startsAt", s.expires_at AS "expiresAt", s.reason
           FROM tenant_subscriptions s
           JOIN subscription_plans p ON p.plan_id = s.plan_id
           JOIN tenants t ON t.tenant_id = s.tenant_id
          WHERE s.status IN ('trial', 'active', 'grace')
            AND s.expires_at > now()
            AND s.expires_at <= now() + interval '7 days'
            AND p.status = 'active'`,
      )
      let created = 0
      for (const subscription of due) {
        const amountMinor = num(subscription.priceMinor)
        if (amountMinor <= 0) continue
        const periodStart = new Date(subscription.expiresAt)
        const periodEnd = addDays(periodStart, intervalDays(subscription.billingInterval))
        const inserted = await one<{ invoiceId: string }>(
          client,
          `INSERT INTO billing_invoices (
             tenant_id, subscription_id, plan_id, status, currency_code, amount_minor,
             period_start, period_end, due_at, notes, created_by_admin_id
           ) VALUES ($1, $2, $3, 'open', $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (subscription_id, period_start, period_end) DO NOTHING
           RETURNING invoice_id AS "invoiceId"`,
          [
            subscription.tenantId,
            subscription.subscriptionId,
            subscription.planId,
            subscription.currencyCode,
            amountMinor,
            periodStart,
            periodEnd,
            periodStart,
            'Automatic renewal invoice; payment requires verified provider confirmation',
            actorId,
          ],
        )
        if (inserted) {
          created += 1
          await insertPlatformAudit(client, {
            adminId: actorId,
            action: 'billing.invoice.renewal_created',
            targetType: 'billing_invoice',
            targetId: inserted.invoiceId,
            reason: 'Automatic renewal invoice',
            afterJson: { subscriptionId: subscription.subscriptionId, amountMinor, currencyCode: subscription.currencyCode },
          })
        }
        await createOutbox(client, {
          tenantId: subscription.tenantId,
          subscriptionId: subscription.subscriptionId,
          invoiceId: inserted?.invoiceId ?? null,
          eventType: 'subscription_expiring',
          dedupeKey: `subscription-expiring:${subscription.subscriptionId}:${iso(subscription.expiresAt)}`,
          payload: {
            tenantId: subscription.tenantId,
            subscriptionId: subscription.subscriptionId,
            expiresAt: iso(subscription.expiresAt),
            status: 'expiring',
          },
        })
      }
      return { scanned: due.length, created }
    })
  }

  async function processNotifications(_auth: AuthenticatedUser) {
    const rows = await many<{ outboxId: string }>(
      pools.platform,
      `SELECT outbox_id AS "outboxId" FROM billing_notification_outbox
        WHERE status IN ('pending', 'failed') AND next_attempt_at <= now()
        ORDER BY next_attempt_at ASC LIMIT 100`,
    )
    // No delivery transport is selected in Phase 9. Rows deliberately stay
    // pending: marking them sent without a delivery result would be a false claim.
    return { scanned: rows.length, delivered: 0, unavailable: true }
  }

  async function checkout(auth: AuthenticatedUser, invoiceId: string, input: CheckoutInput) {
    const invoice = await loadInvoice(auth, invoiceId)
    if (invoice.status !== 'open') {
      fail(409, 'INVOICE_NOT_CHECKOUTTABLE', 'لا يمكن بدء الدفع لهذه الفاتورة.')
    }
    const provider = registry.configured()
    // Deterministic per billing cycle: repeated checkout attempts for the same
    // open invoice must not create multiple provider sessions.
    const checkoutFingerprint = createHash('sha256')
      .update(
        [
          invoice.invoiceId,
          invoice.periodStart.toISOString(),
          invoice.periodEnd.toISOString(),
          num(invoice.amountMinor),
          invoice.currencyCode,
        ].join('|'),
      )
      .digest('hex')
      .slice(0, 32)
    const idempotencyKey = `checkout:${invoice.invoiceId}:${checkoutFingerprint}`
    return provider.createCheckout({
      invoiceId: invoice.invoiceId,
      tenantId: invoice.tenantId,
      amountMinor: num(invoice.amountMinor),
      currencyCode: invoice.currencyCode,
      idempotencyKey,
      returnUrl: input.returnUrl,
      cancelUrl: input.cancelUrl,
    })
  }

  async function requestRefund(auth: AuthenticatedUser, input: RefundInput) {
    const actorId = adminId(auth)
    const scopedInvoice = await loadInvoice(auth, input.invoiceId)
    if (!['paid', 'partially_refunded', 'refunded'].includes(scopedInvoice.status)) {
      fail(409, 'INVOICE_NOT_REFUNDABLE', 'يمكن استرداد الفواتير المدفوعة فقط.')
    }

    const provider = registry.configured()
    // The namespace key is generated server-side; a browser must never choose
    // the idempotency key for an external money-moving operation.
    const idempotencyKey = `refund:${scopedInvoice.invoiceId}:${randomToken(16)}`

    return withTransaction(pools.platform, async (client) => {
      const invoice = await one<
        Pick<InvoiceRow, 'invoiceId' | 'tenantId' | 'status' | 'amountMinor' | 'currencyCode' | 'providerCode' | 'providerPaymentRef'>
      >(
        client,
        `SELECT invoice_id AS "invoiceId", tenant_id AS "tenantId", status,
                amount_minor AS "amountMinor", currency_code AS "currencyCode",
                provider_code AS "providerCode", provider_payment_ref AS "providerPaymentRef"
           FROM billing_invoices WHERE invoice_id = $1 FOR UPDATE`,
        [scopedInvoice.invoiceId],
      )
      if (!invoice || !['paid', 'partially_refunded', 'refunded'].includes(invoice.status)) {
        fail(409, 'INVOICE_NOT_REFUNDABLE', 'يمكن استرداد الفواتير المدفوعة فقط.')
      }
      if (invoice.providerCode && invoice.providerCode !== provider.code) {
        fail(409, 'PROVIDER_MISMATCH', 'مزوّد الاسترداد لا يطابق مزوّد الدفع المسجّل للفاتورة.')
      }
      if (!invoice.providerPaymentRef) {
        fail(409, 'PAYMENT_REFERENCE_MISSING', 'الفاتورة لا تحتوي مرجع دفع قابل للاسترداد.')
      }

      // Requested rows reserve balance too, so two concurrent owners cannot
      // both pass the cap check before either refund settles.
      const outstanding = await one<{ total: string }>(
        client,
        `SELECT COALESCE(sum(amount_minor), 0)::text AS total FROM billing_refunds
          WHERE invoice_id = $1 AND status IN ('requested', 'succeeded')`,
        [invoice.invoiceId],
      )
      const remaining = num(invoice.amountMinor) - num(outstanding?.total)
      if (input.amountMinor > remaining) {
        fail(409, 'REFUND_EXCEEDS_REMAINING', 'مبلغ الاسترداد يتجاوز المتبقي القابل للاسترداد من الفاتورة.')
      }

      const result = await provider.refund({
        providerPaymentRef: invoice.providerPaymentRef,
        amountMinor: input.amountMinor,
        currencyCode: invoice.currencyCode,
        idempotencyKey,
        reason: input.reason,
      })

      if (result.internalStatus === 'failed') {
        await client.query(
          `INSERT INTO billing_refunds (
             tenant_id, invoice_id, amount_minor, currency_code, status, reason,
             provider_code, idempotency_key, requested_by_admin_id, processed_at
           ) VALUES ($1, $2, $3, $4, 'failed', $5, $6, $7, $8, now())`,
          [
            invoice.tenantId,
            invoice.invoiceId,
            input.amountMinor,
            invoice.currencyCode,
            input.reason,
            provider.code,
            idempotencyKey,
            actorId,
          ],
        )
        await insertPlatformAudit(client, {
          adminId: actorId,
          action: 'billing.refund.failed',
          targetType: 'billing_refund',
          targetId: invoice.invoiceId,
          reason: input.reason,
          afterJson: { invoiceId: invoice.invoiceId, amountMinor: input.amountMinor },
        })
        return { status: 'failed' as const }
      }

      await client.query(
        `INSERT INTO billing_refunds (
           tenant_id, invoice_id, amount_minor, currency_code, status, reason,
           provider_code, provider_refund_ref, idempotency_key, requested_by_admin_id, processed_at
         ) VALUES ($1, $2, $3, $4, 'succeeded', $5, $6, $7, $8, $9, now())`,
        [
          invoice.tenantId,
          invoice.invoiceId,
          input.amountMinor,
          invoice.currencyCode,
          input.reason,
          provider.code,
          result.providerRefundRef,
          idempotencyKey,
          actorId,
        ],
      )
      await createOutbox(client, {
        tenantId: invoice.tenantId,
        invoiceId: invoice.invoiceId,
        eventType: 'refund_succeeded',
        dedupeKey: `refund-succeeded:${result.providerRefundRef}`,
        payload: {
          tenantId: invoice.tenantId,
          invoiceId: invoice.invoiceId,
          amountMinor: input.amountMinor,
          currencyCode: invoice.currencyCode,
        },
      })
      await insertPlatformAudit(client, {
        adminId: actorId,
        action: 'billing.refund.succeeded',
        targetType: 'billing_refund',
        targetId: result.providerRefundRef,
        reason: input.reason,
        afterJson: { invoiceId: invoice.invoiceId, amountMinor: input.amountMinor },
      })
      return { status: 'succeeded' as const, providerRefundRef: result.providerRefundRef }
    })
  }

  async function processVerifiedEvent(event: ProviderEvent, payloadHash: string): Promise<VerifiedEventResult> {
    if (!registry.availableCodes().includes(event.providerCode)) {
      fail(400, 'WEBHOOK_PROVIDER_UNKNOWN', 'مزوّد الدفع غير معروف.')
    }
    if (!/^[0-9a-f]{64}$/.test(payloadHash)) {
      fail(400, 'WEBHOOK_HASH_INVALID', 'بصمة الحدث غير صالحة.')
    }

    return withTransaction(pools.platform, async (client) => {
      const ledger = await one<{ eventId: string }>(
        client,
        `INSERT INTO payment_webhook_events (
           provider_code, provider_event_id, event_type, payload_hash, processing_status
         ) VALUES ($1, $2, $3, $4, 'received')
         ON CONFLICT (provider_code, provider_event_id) DO NOTHING
         RETURNING event_id AS "eventId"`,
        [event.providerCode, event.providerEventId, event.eventType, payloadHash],
      )
      if (!ledger) {
        const existing = await one<{ invoiceId: string | null }>(
          client,
          `SELECT invoice_id AS "invoiceId" FROM payment_webhook_events
            WHERE provider_code = $1 AND provider_event_id = $2`,
          [event.providerCode, event.providerEventId],
        )
        return { status: 'duplicate', invoiceId: existing?.invoiceId ?? null }
      }

      const reject = async (reason: string, invoiceId: string | null): Promise<VerifiedEventResult> => {
        await client.query(
          `UPDATE payment_webhook_events
              SET processing_status = 'failed', failure_reason = $2, processed_at = now(), invoice_id = $3
            WHERE event_id = $1`,
          [ledger.eventId, reason, invoiceId],
        )
        await insertPlatformAudit(client, {
          action: 'billing.webhook.rejected',
          targetType: 'payment_webhook_event',
          targetId: ledger.eventId,
          reason,
          afterJson: { providerCode: event.providerCode, eventType: event.eventType },
        })
        return { status: 'ignored', invoiceId, reason }
      }

      if (!event.invoiceId) return reject('missing_invoice_reference', null)
      // Serialize all financial checks for this invoice, including the refund
      // cap trigger, against concurrent verified events and owner actions.
      await client.query('SELECT 1 FROM billing_invoices WHERE invoice_id = $1 FOR UPDATE', [event.invoiceId])
      const invoice = await one<InvoiceRow>(
        client,
        `${invoiceSelect} WHERE i.invoice_id = $1`,
        [event.invoiceId],
      )
      if (!invoice) return reject('unknown_invoice', event.invoiceId)
      const isRefundEvent =
        event.internalStatus === 'refunded' || event.internalStatus === 'partially_refunded'
      // On a payment event the amount is the full invoice total. On a refund
      // event it is the refunded portion, so it must not be compared to total.
      if (
        !isRefundEvent &&
        event.amountMinor !== undefined &&
        event.amountMinor !== num(invoice.amountMinor)
      ) {
        return reject('amount_mismatch', invoice.invoiceId)
      }
      if (event.currencyCode && event.currencyCode !== invoice.currencyCode) {
        return reject('currency_mismatch', invoice.invoiceId)
      }

      const webhookIdempotency = `webhook:${event.providerCode}:${event.providerEventId}`
      if (event.internalStatus === 'paid') {
        if (['paid', 'refunded', 'partially_refunded'].includes(invoice.status)) {
          if (invoice.providerPaymentRef === event.providerPaymentRef) {
            await client.query(
              `UPDATE payment_webhook_events
                  SET processing_status = 'processed', processed_at = now(), tenant_id = $2, invoice_id = $3
                WHERE event_id = $1`,
              [ledger.eventId, invoice.tenantId, invoice.invoiceId],
            )
            return { status: 'duplicate', invoiceId: invoice.invoiceId }
          }
          return reject('conflicting_payment_reference', invoice.invoiceId)
        }
        if (!event.providerPaymentRef) return reject('missing_payment_reference', invoice.invoiceId)
        if (!['draft', 'open', 'failed'].includes(invoice.status)) {
          return reject('invoice_not_payable', invoice.invoiceId)
        }

        const paidUpdate = await client.query(
          `UPDATE billing_invoices
              SET status = 'paid', paid_at = now(), provider_code = $2, provider_payment_ref = $3, updated_at = now()
            WHERE invoice_id = $1 AND status IN ('draft', 'open', 'failed')`,
          [invoice.invoiceId, event.providerCode, event.providerPaymentRef],
        )
        if (paidUpdate.rowCount === 0) return reject('invoice_not_payable', invoice.invoiceId)

        // Idempotency follows the money reference, not the event id, so two
        // events for the same capture cannot create two successful attempts.
        const paymentIdempotency = `payment:${event.providerCode}:${event.providerPaymentRef}`
        await client.query(
          `INSERT INTO payment_attempts (
             tenant_id, invoice_id, attempt_no, status, provider_code, provider_payment_ref,
             idempotency_key, completed_at
           ) VALUES ($1, $2,
             (SELECT COALESCE(max(attempt_no), 0) + 1 FROM payment_attempts WHERE invoice_id = $2),
             'succeeded', $3, $4, $5, now())
           ON CONFLICT (provider_code, idempotency_key) DO NOTHING`,
          [invoice.tenantId, invoice.invoiceId, event.providerCode, event.providerPaymentRef, paymentIdempotency],
        )

        const subscription = await loadSubscription(invoice.subscriptionId)
        const sourceStatus = effectiveSubscriptionStatus(subscription)
        if (sourceStatus === 'cancelled') {
          // cancelled is terminal. Keep the money record, but never restore service.
          await insertPlatformAudit(client, {
            action: 'billing.webhook.payment_on_cancelled_subscription',
            targetType: 'billing_invoice',
            targetId: invoice.invoiceId,
            reason: 'Verified payment on a cancelled subscription requires owner review',
            afterJson: { providerCode: event.providerCode, providerPaymentRef: event.providerPaymentRef },
          })
        } else {
          const nextExpiry =
            new Date(invoice.periodEnd).getTime() > new Date(subscription.expiresAt).getTime()
              ? invoice.periodEnd
              : subscription.expiresAt
          await client.query(
            `UPDATE tenant_subscriptions SET status = 'active', expires_at = $2,
                    reason = 'Verified paid invoice', updated_at = now()
              WHERE subscription_id = $1`,
            [invoice.subscriptionId, nextExpiry],
          )
          await writeSubscriptionHistory(client, {
            subscriptionId: invoice.subscriptionId,
            tenantId: invoice.tenantId,
            planId: invoice.planId,
            action: 'verified_payment',
            fromStatus: sourceStatus,
            toStatus: 'active',
            reason: 'Verified paid invoice',
          })
          await createOutbox(client, {
            tenantId: invoice.tenantId,
            invoiceId: invoice.invoiceId,
            subscriptionId: invoice.subscriptionId,
            eventType: 'invoice_paid',
            dedupeKey: `invoice-paid:${invoice.invoiceId}:${event.providerPaymentRef}`,
            payload: {
              tenantId: invoice.tenantId,
              invoiceId: invoice.invoiceId,
              status: 'paid',
              amountMinor: num(invoice.amountMinor),
              currencyCode: invoice.currencyCode,
            },
          })
        }
        await insertPlatformAudit(client, {
          action: 'billing.webhook.payment_confirmed',
          targetType: 'billing_invoice',
          targetId: invoice.invoiceId,
          reason: 'Verified provider event',
          afterJson: {
            providerCode: event.providerCode,
            providerPaymentRef: event.providerPaymentRef,
            subscriptionAction: sourceStatus === 'cancelled' ? 'owner_review' : 'activated',
          },
        })
      } else if (event.internalStatus === 'failed' || event.internalStatus === 'canceled') {
        if (['paid', 'refunded', 'partially_refunded'].includes(invoice.status)) {
          return reject('paid_invoice_cannot_fail', invoice.invoiceId)
        }
        await client.query(
          `UPDATE billing_invoices SET status = 'failed', updated_at = now()
            WHERE invoice_id = $1 AND status IN ('draft', 'open')`,
          [invoice.invoiceId],
        )
        await client.query(
          `INSERT INTO payment_attempts (
             tenant_id, invoice_id, attempt_no, status, provider_code, provider_payment_ref,
             idempotency_key, failure_code, completed_at
           ) VALUES ($1, $2,
             (SELECT COALESCE(max(attempt_no), 0) + 1 FROM payment_attempts WHERE invoice_id = $2),
             'failed', $3, $4, $5, $6, now())
           ON CONFLICT (provider_code, idempotency_key) DO NOTHING`,
          [
            invoice.tenantId,
            invoice.invoiceId,
            event.providerCode,
            event.providerPaymentRef ?? null,
            webhookIdempotency,
            event.eventType.slice(0, 80),
          ],
        )
        await createOutbox(client, {
          tenantId: invoice.tenantId,
          invoiceId: invoice.invoiceId,
          eventType: 'invoice_failed',
          dedupeKey: `invoice-failed:${invoice.invoiceId}:${event.providerEventId}`,
          payload: {
            tenantId: invoice.tenantId,
            invoiceId: invoice.invoiceId,
            status: 'failed',
            amountMinor: num(invoice.amountMinor),
            currencyCode: invoice.currencyCode,
          },
        })
      } else if (event.internalStatus === 'refunded' || event.internalStatus === 'partially_refunded') {
        if (!event.providerRefundRef) return reject('missing_refund_reference', invoice.invoiceId)
        // A webhook never creates money-moving facts by itself. It may only
        // confirm an internal refund row that already carries the provider ref.
        const refund = await one<{
          refundId: string
          invoiceId: string
          status: string
          amountMinor: string | number
        }>(
          client,
          `SELECT refund_id AS "refundId", invoice_id AS "invoiceId", status,
                  amount_minor AS "amountMinor"
             FROM billing_refunds
            WHERE provider_code = $1 AND provider_refund_ref = $2`,
          [event.providerCode, event.providerRefundRef],
        )
        if (!refund) return reject('unmatched_refund_event', invoice.invoiceId)
        if (refund.invoiceId !== invoice.invoiceId) return reject('refund_invoice_mismatch', invoice.invoiceId)
        const amountMinor = event.amountMinor ?? num(refund.amountMinor)
        if (amountMinor !== num(refund.amountMinor)) return reject('refund_amount_mismatch', invoice.invoiceId)
        if (refund.status === 'succeeded') {
          await client.query(
            `UPDATE payment_webhook_events
                SET processing_status = 'processed', processed_at = now(), tenant_id = $2, invoice_id = $3
              WHERE event_id = $1`,
            [ledger.eventId, invoice.tenantId, invoice.invoiceId],
          )
          return { status: 'duplicate', invoiceId: invoice.invoiceId }
        }
        if (refund.status !== 'requested') return reject('refund_not_pending', invoice.invoiceId)

        const settled = await client.query(
          `UPDATE billing_refunds SET status = 'succeeded', processed_at = now()
            WHERE refund_id = $1 AND status = 'requested'`,
          [refund.refundId],
        )
        if (settled.rowCount === 0) return reject('refund_not_pending', invoice.invoiceId)
        await createOutbox(client, {
          tenantId: invoice.tenantId,
          invoiceId: invoice.invoiceId,
          eventType: 'refund_succeeded',
          dedupeKey: `refund-succeeded:${event.providerRefundRef}`,
          payload: {
            tenantId: invoice.tenantId,
            invoiceId: invoice.invoiceId,
            amountMinor,
            currencyCode: invoice.currencyCode,
          },
        })
        await insertPlatformAudit(client, {
          action: 'billing.webhook.refund_confirmed',
          targetType: 'billing_refund',
          targetId: refund.refundId,
          reason: 'Verified provider refund event',
          afterJson: {
            providerCode: event.providerCode,
            providerRefundRef: event.providerRefundRef,
            amountMinor,
          },
        })
      }

      await client.query(
        `UPDATE payment_webhook_events
            SET processing_status = 'processed', processed_at = now(), tenant_id = $2, invoice_id = $3
          WHERE event_id = $1`,
        [ledger.eventId, invoice.tenantId, invoice.invoiceId],
      )
      return { status: 'processed', invoiceId: invoice.invoiceId }
    })
  }

  async function getRevenue(auth: AuthenticatedUser, query: RevenueQuery) {
    adminId(auth)
    const params: unknown[] = []
    const push = (value: unknown): string => {
      params.push(value)
      return `$${params.length}`
    }
    const conditions: string[] = [
      "i.status IN ('paid', 'partially_refunded', 'refunded') AND i.paid_at IS NOT NULL",
    ]
    if (query.tenantId) conditions.push(`i.tenant_id = ${push(query.tenantId)}`)
    if (query.currencyCode) conditions.push(`i.currency_code = ${push(query.currencyCode)}`)
    if (query.from) conditions.push(`i.paid_at >= ${push(new Date(query.from))}`)
    if (query.to) conditions.push(`i.paid_at < ${push(exclusiveUpperBound(query.to))}`)

    const grossRows = await many<{ currencyCode: string; grossMinor: string; paidCount: string }>(
      pools.platform,
      `SELECT i.currency_code AS "currencyCode",
              COALESCE(sum(i.amount_minor), 0)::text AS "grossMinor",
              count(*)::text AS "paidCount"
         FROM billing_invoices i
        WHERE ${conditions.join(' AND ')}
        GROUP BY i.currency_code ORDER BY i.currency_code`,
      params,
    )
    const refundParams: unknown[] = []
    const refundPush = (value: unknown): string => {
      refundParams.push(value)
      return `$${refundParams.length}`
    }
    const refundConditions = ["r.status = 'succeeded'"]
    if (query.tenantId) refundConditions.push(`r.tenant_id = ${refundPush(query.tenantId)}`)
    if (query.currencyCode) refundConditions.push(`r.currency_code = ${refundPush(query.currencyCode)}`)
    if (query.from) refundConditions.push(`r.processed_at >= ${refundPush(new Date(query.from))}`)
    if (query.to) refundConditions.push(`r.processed_at < ${refundPush(exclusiveUpperBound(query.to))}`)
    const refundRows = await many<{ currencyCode: string; refundedMinor: string; refundCount: string }>(
      pools.platform,
      `SELECT r.currency_code AS "currencyCode",
              COALESCE(sum(r.amount_minor), 0)::text AS "refundedMinor",
              count(*)::text AS "refundCount"
         FROM billing_refunds r
        WHERE ${refundConditions.join(' AND ')}
        GROUP BY r.currency_code ORDER BY r.currency_code`,
      refundParams,
    )
    const grossMap = new Map(grossRows.map((row) => [row.currencyCode, row]))
    const refundMap = new Map(refundRows.map((row) => [row.currencyCode, row]))
    const currencies = [...new Set([...grossMap.keys(), ...refundMap.keys()])].sort()
    return currencies.map((currencyCode) => {
      const gross = grossMap.get(currencyCode)
      const refund = refundMap.get(currencyCode)
      const grossMinor = num(gross?.grossMinor)
      const refundedMinor = num(refund?.refundedMinor)
      return {
        currencyCode,
        grossMinor,
        refundedMinor,
        netMinor: grossMinor - refundedMinor,
        paidInvoiceCount: num(gross?.paidCount),
        refundCount: num(refund?.refundCount),
      }
    })
  }

  async function getSummary(auth: AuthenticatedUser) {
    const provider = registry.configured()
    if (auth.platformAdmin) {
      const counts = await one<{
        openCount: string
        paidCount: string
        failedCount: string
        refundedCount: string
      }>(
        pools.platform,
        `SELECT
           count(*) FILTER (WHERE status = 'open')::text AS "openCount",
           count(*) FILTER (WHERE status = 'paid')::text AS "paidCount",
           count(*) FILTER (WHERE status = 'failed')::text AS "failedCount",
           count(*) FILTER (WHERE status IN ('refunded', 'partially_refunded'))::text AS "refundedCount"
          FROM billing_invoices`,
      )
      return {
        scope: 'platform' as const,
        subscription: null,
        invoiceCounts: {
          open: num(counts?.openCount),
          paid: num(counts?.paidCount),
          failed: num(counts?.failedCount),
          refunded: num(counts?.refundedCount),
        },
        providerConfigured: provider.code !== 'none',
        providerCode: provider.code,
      }
    }

    const tenantId = tenantIdFor(auth)
    const subscription = await one<SubscriptionBillingRow>(
      pools.platform,
      `SELECT s.subscription_id AS "subscriptionId", s.tenant_id AS "tenantId",
              t.display_name AS "tenantName", s.plan_id AS "planId", p.name AS "planName",
              p.code AS "planCode", p.billing_interval AS "billingInterval", p.status AS "planStatus",
              p.price_minor AS "priceMinor", p.currency_code AS "currencyCode",
              s.status, s.starts_at AS "startsAt", s.expires_at AS "expiresAt", s.reason
         FROM tenant_subscriptions s
         JOIN subscription_plans p ON p.plan_id = s.plan_id
         JOIN tenants t ON t.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1 AND s.status IN ('trial', 'active', 'grace')
        ORDER BY s.created_at DESC LIMIT 1`,
      [tenantId],
    )
    const counts = await one<{
      openCount: string
      paidCount: string
      failedCount: string
      refundedCount: string
    }>(
      pools.platform,
      `SELECT
         count(*) FILTER (WHERE status = 'open')::text AS "openCount",
         count(*) FILTER (WHERE status = 'paid')::text AS "paidCount",
         count(*) FILTER (WHERE status = 'failed')::text AS "failedCount",
         count(*) FILTER (WHERE status IN ('refunded', 'partially_refunded'))::text AS "refundedCount"
        FROM billing_invoices WHERE tenant_id = $1`,
      [tenantId],
    )
    return {
      scope: 'tenant' as const,
      subscription: subscription
        ? {
            id: subscription.subscriptionId,
            planId: subscription.planId,
            planCode: subscription.planCode,
            planName: subscription.planName,
            status: effectiveSubscriptionStatus(subscription),
            startsAt: iso(subscription.startsAt),
            expiresAt: iso(subscription.expiresAt),
            priceMinor: num(subscription.priceMinor),
            currencyCode: subscription.currencyCode,
            billingInterval: subscription.billingInterval,
          }
        : null,
      invoiceCounts: {
        open: num(counts?.openCount),
        paid: num(counts?.paidCount),
        failed: num(counts?.failedCount),
        refunded: num(counts?.refundedCount),
      },
      providerConfigured: provider.code !== 'none',
      providerCode: provider.code,
    }
  }

  async function verifyWebhook(providerCode: string, rawBody: Buffer, headers: Readonly<Record<string, string | string[] | undefined>>) {
    const adapter = registry.resolve(providerCode)
    const event = await adapter.verifyWebhook({ rawBody, headers })
    if (!event) {
      throw new AppError({ status: 401, code: 'WEBHOOK_SIGNATURE_INVALID', message: 'توقيع الحدث غير صالح.' })
    }
    if (event.providerCode !== adapter.code) {
      throw new AppError({ status: 400, code: 'WEBHOOK_PROVIDER_MISMATCH', message: 'مزوّد الحدث غير مطابق.' })
    }
    const payloadHash = createHash('sha256').update(rawBody).digest('hex')
    return processVerifiedEvent(event, payloadHash)
  }

  return {
    listInvoices,
    getInvoice,
    createInvoice,
    transitionSubscription,
    expireSubscriptions,
    generateRenewalInvoices,
    processNotifications,
    checkout,
    requestRefund,
    processVerifiedEvent,
    verifyWebhook,
    getRevenue,
    getSummary,
  }
}

export type BillingService = ReturnType<typeof createBillingService>
