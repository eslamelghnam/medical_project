import type { Pool, PoolClient, QueryResultRow } from 'pg'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import type { AuthenticatedUser } from '../auth/context.js'
import { insertPlatformAudit } from '../auth/store.js'
import { AppError, zodFieldErrors } from '../lib/errors.js'
import { hashIp, hmacHex, randomToken, tokenHash } from '../lib/crypto.js'
import { hashPassword, passwordPolicy } from '../lib/password.js'
import type {
  ActivateOwnerInput,
  ChangeSubscriptionStatusInput,
  ChangeTenantStatusInput,
  ChangeUserStatusInput,
  CreateOwnerInput,
  CreatePlanInput,
  CreateSubscriptionInput,
  CreateTenantInput,
  SetOwnerClinicianInput,
  UpdatePlanInput,
  UpdateTenantInput,
} from '../schemas/platform.js'

type Queryable = Pool | PoolClient

type PlanRow = {
  planId: string
  code: string
  name: string
  description: string | null
  billingInterval: string
  priceMinor: string | number
  currencyCode: string
  trialDays: number
  featuresJson: unknown
  limitsJson: unknown
  status: string
  createdAt: Date
  total?: string
}

type SubscriptionRow = {
  subscriptionId: string
  tenantId: string
  planId: string
  planName: string | null
  status: string
  startsAt: Date
  expiresAt: Date
  reason: string | null
  createdAt: Date
  total?: string
}

type TenantRow = {
  tenantId: string
  displayName: string
  slug: string
  status: string
  defaultTimezone: string
  defaultCurrency: string
  countryCode: string | null
  ownerClinicianEnabled: boolean
  createdAt: Date
  updatedAt: Date
  subscriptionStatus: string | null
  subscriptionExpiresAt: Date | null
  total?: string
}

type UserRow = {
  userId: string
  fullName: string
  primaryEmail: string | null
  primaryPhoneE164: string | null
  status: string
  mfaEnabled: boolean
  scope: string
  platformRoleName: string | null
  tenantCount: number | string
  createdAt: Date
  totalCount: string | number
}

type AuditRow = {
  auditId: string
  action: string
  targetType: string
  targetId: string | null
  reason: string | null
  actorName: string | null
  createdAt: Date
  total?: string
}

const sensitiveBuckets = new Map<string, { count: number; resetAt: number }>()

function fail(status: number, code: string, message: string): never {
  throw new AppError({ status, code, message })
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === '23505'
}

function isRaiseException(error: unknown): error is { message: string } {
  return (error as { code?: string })?.code === 'P0001'
}

function mapWriteError(error: unknown, conflictCode: string, conflictMessage: string): never {
  if (isUniqueViolation(error)) fail(409, conflictCode, conflictMessage)
  if (isRaiseException(error)) {
    const message = error.message
    if (/already has|not available|critical|self-suspension/i.test(message)) {
      fail(409, conflictCode, message)
    }
  }
  throw error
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

function number(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  return typeof value === 'number' ? value : Number(value)
}

function jsonArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : []
}

function jsonObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function pagination(query: { page: number; pageSize: number }) {
  return { limit: query.pageSize, offset: (query.page - 1) * query.pageSize }
}

function adminId(auth: AuthenticatedUser): string {
  if (!auth.platformAdmin) fail(403, 'PLATFORM_FORBIDDEN', 'هذه الصلاحية مخصصة لمالك المنصة فقط.')
  return auth.platformAdmin.platformAdminId
}

function sensitiveLimit(request: FastifyRequest, reply: FastifyReply, action: string, max = 30): void {
  const auth = request.auth
  const actor = auth?.platformAdmin?.platformAdminId ?? hashIp(request.ip, 'sensitive')
  const key = `${action}:${actor}`
  const now = Date.now()
  const bucket = sensitiveBuckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    sensitiveBuckets.set(key, { count: 1, resetAt: now + 10 * 60_000 })
    return
  }
  bucket.count += 1
  if (bucket.count > max) {
    reply.header('retry-after', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))))
    fail(429, 'RATE_LIMIT_EXCEEDED', 'تم تجاوز حد العمليات الحساسة. يُرجى المحاولة لاحقاً.')
  }
}

async function withPlatformTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
  adminId?: string,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    if (adminId) {
      await client.query("SELECT set_config('app.current_admin_id', $1, true)", [adminId])
    }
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

function revokeSessionsInTransaction(client: PoolClient, userId: string): Promise<void> {
  return client
    .query(
      `UPDATE sessions SET status = 'revoked', revoked_at = now(), token_hash = 'revoked:' || session_id::text
       WHERE user_id = $1 AND status <> 'revoked'`,
      [userId],
    )
    .then(() => undefined)
}

export function effectiveSubscriptionStatus(row: Pick<SubscriptionRow, 'status' | 'expiresAt'>): string {
  if (['trial', 'active', 'grace'].includes(row.status) && new Date(row.expiresAt).getTime() <= Date.now()) {
    return 'expired'
  }
  return row.status
}

function planDto(row: PlanRow) {
  return {
    id: row.planId,
    code: row.code,
    name: row.name,
    description: row.description,
    billingInterval: row.billingInterval,
    priceMinor: number(row.priceMinor),
    currencyCode: row.currencyCode,
    trialDays: row.trialDays,
    features: jsonArray(row.featuresJson),
    limits: jsonObject(row.limitsJson),
    status: row.status,
    createdAt: iso(row.createdAt),
  }
}

function subscriptionDto(row: SubscriptionRow) {
  return {
    id: row.subscriptionId,
    tenantId: row.tenantId,
    planId: row.planId,
    planName: row.planName,
    status: effectiveSubscriptionStatus(row),
    storedStatus: row.status,
    startsAt: iso(row.startsAt),
    expiresAt: iso(row.expiresAt),
    reason: row.reason,
    createdAt: iso(row.createdAt),
  }
}

function userDto(row: UserRow) {
  return {
    id: row.userId,
    fullName: row.fullName,
    email: row.primaryEmail,
    phone: row.primaryPhoneE164,
    status: row.status,
    scope: row.scope,
    roleName: row.platformRoleName,
    tenantCount: number(row.tenantCount),
    mfaEnabled: Boolean(row.mfaEnabled),
    createdAt: iso(row.createdAt),
  }
}

const tenantTransitions: Record<string, string[]> = {
  trial: ['active', 'suspended'],
  active: ['suspended'],
  grace: ['active', 'suspended'],
  suspended: ['active'],
  expired: [],
  closed: [],
}

export const subscriptionTransitions: Record<string, string[]> = {
  trial: ['active', 'suspended', 'expired', 'cancelled'],
  active: ['grace', 'suspended', 'expired', 'cancelled'],
  grace: ['active', 'suspended', 'expired', 'cancelled'],
  suspended: ['active', 'cancelled'],
  // The legacy platform status endpoint keeps expired terminal. Billing's
  // transition service is the only owner path allowed to reactivate an expired
  // subscription, and it must supply a new paid period or an explicit extension.
  // A stale `expired -> expired` self-transition is not a meaningful action.
  expired: [],
  cancelled: [],
}

export function createPlatformService(context: AuthContext) {
  const { pools, config } = context

  async function getPlan(planId: string, db: Queryable = pools.platform): Promise<PlanRow> {
    const plan = await one<PlanRow>(
      db,
      `SELECT plan_id AS "planId", code, name, description, billing_interval AS "billingInterval",
              price_minor AS "priceMinor", currency_code AS "currencyCode", trial_days AS "trialDays",
              features_json AS "featuresJson", limits_json AS "limitsJson", status, created_at AS "createdAt"
       FROM subscription_plans WHERE plan_id = $1`,
      [planId],
    )
    if (!plan) fail(404, 'PLAN_NOT_FOUND', 'الباقة غير موجودة.')
    return plan
  }

  async function getTenant(tenantId: string): Promise<Record<string, unknown>> {
    const tenant = await one<TenantRow>(
      pools.platform,
      `SELECT t.tenant_id AS "tenantId", t.display_name AS "displayName", t.slug, t.status,
              t.default_timezone AS "defaultTimezone", t.default_currency AS "defaultCurrency",
              t.country_code AS "countryCode", t.owner_clinician_enabled AS "ownerClinicianEnabled",
              t.created_at AS "createdAt", t.updated_at AS "updatedAt",
              s.status AS "subscriptionStatus", s.expires_at AS "subscriptionExpiresAt"
       FROM tenants t
       LEFT JOIN LATERAL (
         SELECT status, expires_at FROM tenant_subscriptions ts
          WHERE ts.tenant_id = t.tenant_id AND ts.status IN ('trial', 'active', 'grace')
          ORDER BY ts.created_at DESC LIMIT 1
       ) s ON true
       WHERE t.tenant_id = $1 AND t.deleted_at IS NULL`,
      [tenantId],
    )
    if (!tenant) fail(404, 'TENANT_NOT_FOUND', 'العيادة غير موجودة.')

    const summary = await one<{
      branchCount: number | string
      ownerCount: number | string
      userCount: number | string
      planName: string | null
    }>(
      pools.platform,
      `SELECT branch_count AS "branchCount", owner_count AS "ownerCount", user_count AS "userCount", plan_name AS "planName"
       FROM app.platform_tenant_summary($1)`,
      [tenantId],
    )
    const owners = await many<{
      userId: string
      fullName: string
      primaryEmail: string | null
      membershipStatus: string
      mfaEnabled: boolean
    }>(pools.platform, `SELECT user_id AS "userId", full_name AS "fullName", primary_email AS "primaryEmail",
      membership_status AS "membershipStatus", mfa_enabled AS "mfaEnabled"
      FROM app.platform_tenant_owners($1)`, [tenantId])

    return {
      id: tenant.tenantId,
      name: tenant.displayName,
      slug: tenant.slug,
      status: tenant.status,
      timezone: tenant.defaultTimezone,
      currencyCode: tenant.defaultCurrency,
      countryCode: tenant.countryCode,
      ownerClinician: tenant.ownerClinicianEnabled,
      createdAt: iso(tenant.createdAt),
      updatedAt: iso(tenant.updatedAt),
      subscriptionStatus: tenant.subscriptionStatus
        ? effectiveSubscriptionStatus({
            status: tenant.subscriptionStatus,
            expiresAt: tenant.subscriptionExpiresAt ?? new Date(0),
          })
        : null,
      subscriptionExpiresAt: iso(tenant.subscriptionExpiresAt),
      planName: summary?.planName ?? null,
      branchCount: number(summary?.branchCount),
      ownerCount: number(summary?.ownerCount),
      userCount: number(summary?.userCount),
      owners: owners.map((owner) => ({
        id: owner.userId,
        fullName: owner.fullName,
        email: owner.primaryEmail,
        membershipStatus: owner.membershipStatus,
        mfaEnabled: Boolean(owner.mfaEnabled),
      })),
    }
  }

  async function getSubscription(subscriptionId: string, db: Queryable = pools.platform): Promise<SubscriptionRow> {
    const row = await one<SubscriptionRow>(
      db,
      `SELECT s.subscription_id AS "subscriptionId", s.tenant_id AS "tenantId", s.plan_id AS "planId",
              p.name AS "planName", s.status, s.starts_at AS "startsAt", s.expires_at AS "expiresAt",
              s.reason, s.created_at AS "createdAt"
       FROM tenant_subscriptions s
       JOIN subscription_plans p ON p.plan_id = s.plan_id
       WHERE s.subscription_id = $1`,
      [subscriptionId],
    )
    if (!row) fail(404, 'SUBSCRIPTION_NOT_FOUND', 'الاشتراك غير موجود.')
    return row
  }

  async function getUser(userId: string): Promise<Record<string, unknown>> {
    const row = await one<UserRow>(
      pools.platform,
      `SELECT user_id AS "userId", full_name AS "fullName", primary_email AS "primaryEmail",
              primary_phone_e164 AS "primaryPhoneE164", status,
              (mfa_enabled_at IS NOT NULL) AS "mfaEnabled", created_at AS "createdAt",
              'account'::text AS scope, NULL::varchar AS "platformRoleName", 0 AS "tenantCount",
              '0'::text AS "totalCount"
       FROM users WHERE user_id = $1`,
      [userId],
    )
    if (!row) fail(404, 'USER_NOT_FOUND', 'الحساب غير موجود.')
    const memberships = await many<{
      tenantId: string
      tenantName: string
      roleName: string
      membershipStatus: string
    }>(
      pools.platform,
      `SELECT tenant_id AS "tenantId", tenant_name AS "tenantName", role_name AS "roleName",
              membership_status AS "membershipStatus"
       FROM app.platform_user_memberships($1)`,
      [userId],
    )
    // Scope is resolved from authoritative platform/membership data, never from the client.
    const platformRole = await one<{ roleName: string }>(
      pools.platform,
      `SELECT role_name AS "roleName" FROM platform_admins WHERE user_id = $1 AND status = 'active'`,
      [userId],
    )
    return {
      ...userDto({ ...row, scope: platformRole ? 'platform' : memberships.length ? 'tenant_staff' : 'unassigned', platformRoleName: platformRole?.roleName ?? null, tenantCount: memberships.length }),
      memberships: memberships.map((membership) => ({
        tenantId: membership.tenantId,
        tenantName: membership.tenantName,
        roleName: membership.roleName,
        status: membership.membershipStatus,
      })),
    }
  }

  return {
    async dashboard() {
      const row = await one<Record<string, string>>(
        pools.platform,
        `SELECT
           (SELECT count(*)::text FROM tenants WHERE deleted_at IS NULL) AS "totalClinics",
           (SELECT count(*)::text FROM tenants WHERE deleted_at IS NULL AND status = 'active') AS "activeClinics",
           (SELECT count(*)::text FROM tenants WHERE deleted_at IS NULL AND status = 'suspended') AS "suspendedClinics",
           (SELECT count(*)::text FROM tenants WHERE deleted_at IS NULL AND status = 'trial') AS "trialClinics",
           (SELECT count(*)::text FROM tenant_subscriptions
             WHERE status = 'active' AND expires_at > now()) AS "activeSubscriptions",
           (SELECT count(*)::text FROM tenant_subscriptions
             WHERE status IN ('trial', 'active', 'grace') AND expires_at <= now()) AS "expiredSubscriptions",
           (SELECT count(*)::text FROM tenants
             WHERE deleted_at IS NULL AND created_at >= now() - interval '30 days') AS "newClinicsLast30Days"`,
      )
      return {
        status: 'ok',
        metrics: {
          totalClinics: number(row?.totalClinics),
          activeClinics: number(row?.activeClinics),
          suspendedClinics: number(row?.suspendedClinics),
          trialClinics: number(row?.trialClinics),
          activeSubscriptions: number(row?.activeSubscriptions),
          expiredSubscriptions: number(row?.expiredSubscriptions),
          newClinicsLast30Days: number(row?.newClinicsLast30Days),
        },
      }
    },

    async listPlans(query: { page: number; pageSize: number; search?: string; status?: string }) {
      const { limit, offset } = pagination(query)
      const rows = await many<PlanRow>(
        pools.platform,
        `SELECT plan_id AS "planId", code, name, description, billing_interval AS "billingInterval",
                price_minor AS "priceMinor", currency_code AS "currencyCode", trial_days AS "trialDays",
                features_json AS "featuresJson", limits_json AS "limitsJson", status, created_at AS "createdAt",
                count(*) OVER () AS total
         FROM subscription_plans
         WHERE ($1::text IS NULL OR name ILIKE '%' || $1 || '%' OR code ILIKE '%' || $1 || '%')
           AND ($2::text IS NULL OR status = $2)
         ORDER BY name, plan_id LIMIT $3 OFFSET $4`,
        [query.search ?? null, query.status ?? null, limit, offset],
      )
      return { items: rows.map(planDto), total: number(rows[0]?.total) }
    },

    async createPlan(request: FastifyRequest, reply: FastifyReply, input: CreatePlanInput) {
      sensitiveLimit(request, reply, 'plan-create')
      const adminIdValue = adminId(request.auth!)
      try {
        return await withPlatformTransaction(pools.platform, async (client) => {
          const row = await one<PlanRow>(
            client,
            `INSERT INTO subscription_plans
               (code, name, description, billing_interval, price_minor, currency_code, trial_days, features_json, limits_json, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, 'active')
             RETURNING plan_id AS "planId", code, name, description, billing_interval AS "billingInterval",
               price_minor AS "priceMinor", currency_code AS "currencyCode", trial_days AS "trialDays",
               features_json AS "featuresJson", limits_json AS "limitsJson", status, created_at AS "createdAt"`,
            [
              input.code.toLowerCase(),
              input.name,
              input.description ?? null,
              input.billingInterval,
              input.priceMinor,
              input.currencyCode,
              input.trialDays,
              JSON.stringify(input.features),
              JSON.stringify(input.limits),
            ],
          )
          await insertPlatformAudit(client, {
            adminId: adminIdValue,
            action: 'plan_created',
            targetType: 'subscription_plan',
            targetId: row!.planId,
            reason: 'Administrative plan creation',
            afterJson: { code: row!.code, name: row!.name, status: row!.status },
          })
          return planDto(row!)
        })
      } catch (error) {
        return mapWriteError(error, 'PLAN_CONFLICT', 'توجد باقة بنفس المعرّف أو الاسم.')
      }
    },

    async updatePlan(request: FastifyRequest, reply: FastifyReply, planId: string, input: UpdatePlanInput) {
      sensitiveLimit(request, reply, 'plan-update')
      const adminIdValue = adminId(request.auth!)
      try {
        return await withPlatformTransaction(pools.platform, async (client) => {
          const before = await getPlan(planId, client)
          const assignments: string[] = []
          const values: unknown[] = [planId]
          const add = (column: string, value: unknown) => {
            values.push(value)
            assignments.push(`${column} = $${values.length}`)
          }
          if (input.name !== undefined) add('name', input.name)
          if (input.description !== undefined) add('description', input.description)
          if (input.billingInterval !== undefined) add('billing_interval', input.billingInterval)
          if (input.priceMinor !== undefined) add('price_minor', input.priceMinor)
          if (input.currencyCode !== undefined) add('currency_code', input.currencyCode)
          if (input.trialDays !== undefined) add('trial_days', input.trialDays)
          if (input.features !== undefined) add('features_json', JSON.stringify(input.features))
          if (input.limits !== undefined) add('limits_json', JSON.stringify(input.limits))
          if (input.status !== undefined) add('status', input.status)
          await client.query(`UPDATE subscription_plans SET ${assignments.join(', ')} WHERE plan_id = $1`, values)
          const after = await getPlan(planId, client)
          await insertPlatformAudit(client, {
            adminId: adminIdValue,
            action: 'plan_updated',
            targetType: 'subscription_plan',
            targetId: planId,
            reason: 'Administrative plan update',
            beforeJson: { status: before.status, name: before.name, priceMinor: number(before.priceMinor) },
            afterJson: { status: after.status, name: after.name, priceMinor: number(after.priceMinor) },
          })
          return planDto(after)
        })
      } catch (error) {
        return mapWriteError(error, 'PLAN_CONFLICT', 'توجد باقة بنفس المعرّف أو الاسم.')
      }
    },

    async listTenants(
      query: { page: number; pageSize: number; search?: string; status?: string; sort?: 'name' | 'created' | 'status' | 'expiry' },
    ) {
      const { limit, offset } = pagination(query)
      const order =
        query.sort === 'created'
          ? 't.created_at DESC'
          : query.sort === 'status'
            ? 't.status, t.display_name'
            : query.sort === 'expiry'
              ? 's.expires_at NULLS LAST, t.display_name'
              : 't.display_name'
      const rows = await many<TenantRow>(
        pools.platform,
        `SELECT t.tenant_id AS "tenantId", t.display_name AS "displayName", t.slug, t.status,
                t.default_timezone AS "defaultTimezone", t.default_currency AS "defaultCurrency",
                t.country_code AS "countryCode", t.owner_clinician_enabled AS "ownerClinicianEnabled",
                t.created_at AS "createdAt", t.updated_at AS "updatedAt",
                s.status AS "subscriptionStatus", s.expires_at AS "subscriptionExpiresAt",
                count(*) OVER () AS total
         FROM tenants t
         LEFT JOIN LATERAL (
           SELECT status, expires_at FROM tenant_subscriptions ts
            WHERE ts.tenant_id = t.tenant_id AND ts.status IN ('trial', 'active', 'grace')
            ORDER BY ts.created_at DESC LIMIT 1
         ) s ON true
         WHERE t.deleted_at IS NULL
           AND ($1::text IS NULL OR t.display_name ILIKE '%' || $1 || '%' OR t.slug::text ILIKE '%' || $1 || '%' OR t.tenant_id::text ILIKE '%' || $1 || '%')
           AND ($2::text IS NULL OR t.status = $2)
         ORDER BY ${order} LIMIT $3 OFFSET $4`,
        [query.search ?? null, query.status ?? null, limit, offset],
      )
      return {
        items: rows.map((row) => ({
          id: row.tenantId,
          name: row.displayName,
          slug: row.slug,
          status: row.status,
          timezone: row.defaultTimezone,
          currencyCode: row.defaultCurrency,
          countryCode: row.countryCode,
          ownerClinician: row.ownerClinicianEnabled,
          createdAt: iso(row.createdAt),
          updatedAt: iso(row.updatedAt),
          subscriptionStatus: row.subscriptionStatus
            ? effectiveSubscriptionStatus({
                status: row.subscriptionStatus,
                expiresAt: row.subscriptionExpiresAt ?? new Date(0),
              })
            : null,
          subscriptionExpiresAt: iso(row.subscriptionExpiresAt),
        })),
        total: number(rows[0]?.total),
      }
    },

    getTenant,

    async createTenant(request: FastifyRequest, reply: FastifyReply, input: CreateTenantInput) {
      sensitiveLimit(request, reply, 'tenant-create')
      const adminIdValue = adminId(request.auth!)
      try {
        const tenantId = await withPlatformTransaction(pools.platform, async (client) => {
          const plan = await getPlan(input.planId, client)
          if (plan.status !== 'active') fail(409, 'PLAN_INACTIVE', 'الباقة غير متاحة للاستخدام.')
          const created = await one<{ id: string }>(
            client,
            `SELECT app.platform_create_tenant_base($1, $2, $3, $4, $5, $6, $7)::text AS id`,
            [
              input.displayName,
              input.slug,
              input.timezone,
              input.currencyCode,
              input.countryCode ?? null,
              adminIdValue,
              input.reason,
            ],
          )
          const newTenantId = created!.id
          if (input.ownerClinician) {
            await client.query('UPDATE tenants SET owner_clinician_enabled = true WHERE tenant_id = $1', [newTenantId])
          }
          const trialDays = Math.max(1, plan.trialDays)
          const subscription = await one<{ subscriptionId: string; expiresAt: Date }>(
            client,
            `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, starts_at, expires_at, reason, created_by_admin_id)
             VALUES ($1, $2, 'trial', now(), now() + ($3 || ' days')::interval, $4, $5)
             RETURNING subscription_id AS "subscriptionId", expires_at AS "expiresAt"`,
            [newTenantId, plan.planId, trialDays, `Synthetic trial provisioned: ${input.reason}`, adminIdValue],
          )
          await client.query(
            `INSERT INTO subscription_history (subscription_id, tenant_id, plan_id, action, to_status, reason, actor_admin_id, after_json)
             VALUES ($1, $2, $3, 'subscription_created', 'trial', $4, $5, $6::jsonb)`,
            [
              subscription!.subscriptionId,
              newTenantId,
              plan.planId,
              input.reason,
              adminIdValue,
              JSON.stringify({ status: 'trial', planId: plan.planId, expiresAt: subscription!.expiresAt }),
            ],
          )
          await insertPlatformAudit(client, {
            adminId: adminIdValue,
            action: 'tenant_created',
            targetType: 'tenant',
            targetId: newTenantId,
            reason: input.reason,
            afterJson: {
              displayName: input.displayName,
              slug: input.slug,
              status: 'trial',
              ownerClinicianEnabled: input.ownerClinician,
            },
          })
          await insertPlatformAudit(client, {
            adminId: adminIdValue,
            action: 'subscription_created',
            targetType: 'tenant',
            targetId: newTenantId,
            reason: input.reason,
            afterJson: { status: 'trial', planId: plan.planId },
          })
          return newTenantId
        }, adminIdValue)
        return await getTenant(tenantId)
      } catch (error) {
        return mapWriteError(error, 'TENANT_CONFLICT', 'توجد عيادة بنفس المعرّف أو الرابط.')
      }
    },

    async updateTenant(request: FastifyRequest, reply: FastifyReply, tenantId: string, input: UpdateTenantInput) {
      sensitiveLimit(request, reply, 'tenant-update')
      const adminIdValue = adminId(request.auth!)
      try {
        await withPlatformTransaction(pools.platform, async (client) => {
          const before = await one<TenantRow>(
            client,
            `SELECT tenant_id AS "tenantId", display_name AS "displayName", status,
                    default_timezone AS "defaultTimezone", default_currency AS "defaultCurrency",
                    country_code AS "countryCode"
             FROM tenants WHERE tenant_id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [tenantId],
          )
          if (!before) fail(404, 'TENANT_NOT_FOUND', 'العيادة غير موجودة.')
          const assignments: string[] = []
          const values: unknown[] = [tenantId]
          const add = (column: string, value: unknown) => {
            values.push(value)
            assignments.push(`${column} = $${values.length}`)
          }
          if (input.displayName !== undefined) add('display_name', input.displayName)
          if (input.timezone !== undefined) add('default_timezone', input.timezone)
          if (input.currencyCode !== undefined) add('default_currency', input.currencyCode)
          if (input.countryCode !== undefined) add('country_code', input.countryCode)
          await client.query(`UPDATE tenants SET ${assignments.join(', ')} WHERE tenant_id = $1`, values)
          await insertPlatformAudit(client, {
            adminId: adminIdValue,
            action: 'tenant_updated',
            targetType: 'tenant',
            targetId: tenantId,
            reason: input.reason,
            beforeJson: { displayName: before.displayName, timezone: before.defaultTimezone },
            afterJson: { displayName: input.displayName ?? before.displayName, timezone: input.timezone ?? before.defaultTimezone },
          })
        })
        return await getTenant(tenantId)
      } catch (error) {
        return mapWriteError(error, 'TENANT_CONFLICT', 'تعذر تحديث العيادة.')
      }
    },

    async changeTenantStatus(
      request: FastifyRequest,
      reply: FastifyReply,
      tenantId: string,
      input: ChangeTenantStatusInput,
    ) {
      sensitiveLimit(request, reply, 'tenant-status')
      const adminIdValue = adminId(request.auth!)
      await withPlatformTransaction(pools.platform, async (client) => {
        const tenant = await one<{ status: string; displayName: string }>(
          client,
          'SELECT status, display_name AS "displayName" FROM tenants WHERE tenant_id = $1 AND deleted_at IS NULL FOR UPDATE',
          [tenantId],
        )
        if (!tenant) fail(404, 'TENANT_NOT_FOUND', 'العيادة غير موجودة.')
        const allowed = tenantTransitions[tenant.status] ?? []
        if (!allowed.includes(input.status)) {
          fail(409, 'INVALID_TENANT_TRANSITION', `لا يمكن تغيير حالة العيادة من ${tenant.status} إلى ${input.status}.`)
        }
        if (tenant.status === 'expired' && input.status === 'active') {
          const current = await one<{ expiresAt: Date }>(
            client,
            `SELECT expires_at AS "expiresAt" FROM tenant_subscriptions
             WHERE tenant_id = $1 AND status IN ('trial', 'active', 'grace')
             ORDER BY created_at DESC LIMIT 1`,
            [tenantId],
          )
          if (!current || new Date(current.expiresAt).getTime() <= Date.now()) {
            fail(409, 'INVALID_TENANT_TRANSITION', 'يلزم اشتراك ساري قبل تفعيل عيادة منتهية.')
          }
        }
        await client.query('UPDATE tenants SET status = $2 WHERE tenant_id = $1', [tenantId, input.status])
        await client.query(
          `INSERT INTO tenant_status_history (tenant_id, from_status, to_status, reason, actor_admin_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [tenantId, tenant.status, input.status, input.reason, adminIdValue],
        )
        await insertPlatformAudit(client, {
          adminId: adminIdValue,
          action: input.status === 'suspended' ? 'tenant_suspended' : 'tenant_activated',
          targetType: 'tenant',
          targetId: tenantId,
          reason: input.reason,
          beforeJson: { status: tenant.status },
          afterJson: { status: input.status, displayName: tenant.displayName },
        })
      })
      return await getTenant(tenantId)
    },

    async setOwnerClinician(
      request: FastifyRequest,
      reply: FastifyReply,
      tenantId: string,
      input: SetOwnerClinicianInput,
    ) {
      sensitiveLimit(request, reply, 'owner-clinician-update')
      const adminIdValue = adminId(request.auth!)
      await withPlatformTransaction(pools.platform, async (client) => {
        const before = await one<{ enabled: boolean }>(
          client,
          `SELECT owner_clinician_enabled AS enabled
           FROM tenants WHERE tenant_id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [tenantId],
        )
        if (!before) fail(404, 'TENANT_NOT_FOUND', 'العيادة غير موجودة.')
        await client.query('UPDATE tenants SET owner_clinician_enabled = $2 WHERE tenant_id = $1', [
          tenantId,
          input.enabled,
        ])
        const changedAt = new Date().toISOString()
        await insertPlatformAudit(client, {
          adminId: adminIdValue,
          action: input.enabled ? 'owner_clinician_enabled' : 'owner_clinician_disabled',
          targetType: 'tenant',
          targetId: tenantId,
          reason: input.reason,
          beforeJson: { ownerClinicianEnabled: before.enabled },
          afterJson: { ownerClinicianEnabled: input.enabled, changedAt },
        })
      })
      return await getTenant(tenantId)
    },

    async provisionOwner(request: FastifyRequest, reply: FastifyReply, input: CreateOwnerInput) {
      sensitiveLimit(request, reply, 'owner-provision', 20)
      const adminIdValue = adminId(request.auth!)
      try {
        return await withPlatformTransaction(pools.platform, async (client) => {
          const existing = await one<{ total: string }>(
            client,
            'SELECT count(*)::text AS total FROM users WHERE lower(primary_email::text) = lower($1) OR primary_phone_e164 = $1',
            [input.email],
          )
          if (Number(existing?.total ?? 0) > 0) {
            fail(409, 'OWNER_CONFLICT', 'توجد هوية مستخدم بهذا البريد أو الرقم بالفعل.')
          }
          const user = await one<{ userId: string }>(
            client,
            `INSERT INTO users (full_name, primary_email, status) VALUES ($1, $2, 'active')
             RETURNING user_id::text AS "userId"`,
            [input.fullName, input.email],
          )
          const userId = user!.userId
          await client.query(
            `INSERT INTO identities (user_id, provider, provider_key, password_hash)
             VALUES ($1, 'password', $2, NULL)`,
            [userId, hmacHex(config.SESSION_PEPPER, `identity:${input.email.trim().toLowerCase()}`)],
          )
          await one<{ membershipId: string }>(
            client,
            `SELECT app.platform_provision_owner_membership($1, $2, $3, $4)::text AS "membershipId"`,
            [input.tenantId, userId, adminIdValue, input.reason],
          )
          const activationToken = randomToken(32)
          const expiresAt = new Date(Date.now() + 24 * 3_600_000)
          await client.query(
            `INSERT INTO account_activations (tenant_id, user_id, token_hash, expires_at, invited_by_admin_id)
             VALUES ($1, $2, $3, $4, $5)`,
            [input.tenantId, userId, tokenHash(activationToken, config.SESSION_PEPPER), expiresAt, adminIdValue],
          )
          await insertPlatformAudit(client, {
            adminId: adminIdValue,
            action: 'tenant_owner_provisioned',
            targetType: 'user',
            targetId: userId,
            reason: input.reason,
            afterJson: { tenantId: input.tenantId, status: 'invited' },
          })
          return {
            status: 'ok',
            userId,
            tenantId: input.tenantId,
            activationToken,
            expiresAt: expiresAt.toISOString(),
          }
        }, adminIdValue)
      } catch (error) {
        return mapWriteError(error, 'OWNER_CONFLICT', 'تعذر إنشاء مالك العيادة؛ تحقق من العيادة والهوية.')
      }
    },

    async activateOwner(request: FastifyRequest, reply: FastifyReply, input: ActivateOwnerInput) {
      const tokenDigest = tokenHash(input.token, config.SESSION_PEPPER)
      sensitiveLimit(request, reply, `owner-activation:${tokenDigest}`, 10)
      const password = passwordPolicy.safeParse(input.password)
      if (!password.success) {
        throw new AppError({
          status: 400,
          code: 'PASSWORD_POLICY',
          message: 'كلمة المرور لا تستوفي السياسة المطلوبة.',
          fieldErrors: zodFieldErrors(password.error),
        })
      }
      try {
        return await withPlatformTransaction(pools.platform, async (client) => {
          const activation = await one<{ activationId: string; tenantId: string; userId: string; expiresAt: Date }>(
            client,
            `SELECT activation_id AS "activationId", tenant_id AS "tenantId", user_id AS "userId", expires_at AS "expiresAt"
             FROM account_activations
             WHERE token_hash = $1 AND purpose = 'tenant_owner_activation' AND consumed_at IS NULL FOR UPDATE`,
            [tokenDigest],
          )
          if (!activation || new Date(activation.expiresAt).getTime() <= Date.now()) {
            fail(401, 'ACTIVATION_INVALID', 'رابط التفعيل غير صالح أو منتهي.')
          }
          const identity = await one<{ identityId: string; passwordHash: string | null }>(
            client,
            `SELECT identity_id AS "identityId", password_hash AS "passwordHash"
             FROM identities WHERE user_id = $1 AND provider = 'password'`,
            [activation.userId],
          )
          if (!identity || identity.passwordHash) {
            fail(401, 'ACTIVATION_INVALID', 'رابط التفعيل غير صالح أو منتهي.')
          }
          const passwordHash = await hashPassword(password.data, config)
          await client.query(
            `UPDATE identities SET password_hash = $2, password_changed_at = now() WHERE identity_id = $1`,
            [identity.identityId, passwordHash],
          )
          await client.query('UPDATE account_activations SET consumed_at = now() WHERE activation_id = $1', [
            activation.activationId,
          ])
          await client.query('SELECT app.platform_activate_owner_membership($1, $2)', [activation.userId, activation.tenantId])
          await revokeSessionsInTransaction(client, activation.userId)
          await insertPlatformAudit(client, {
            adminId: null,
            action: 'tenant_owner_activated',
            targetType: 'user',
            targetId: activation.userId,
            reason: 'Activation token redeemed by invitee',
            afterJson: { tenantId: activation.tenantId, membershipStatus: 'active' },
          })
          return { status: 'ok', userId: activation.userId, tenantId: activation.tenantId }
        })
      } catch (error) {
        return mapWriteError(error, 'ACTIVATION_INVALID', 'رابط التفعيل غير صالح أو منتهي.')
      }
    },

    async listSubscriptions(
      query: { page: number; pageSize: number; search?: string; status?: string },
      tenantId?: string,
    ) {
      const { limit, offset } = pagination(query)
      const rows = await many<SubscriptionRow>(
        pools.platform,
        `SELECT s.subscription_id AS "subscriptionId", s.tenant_id AS "tenantId", s.plan_id AS "planId",
                p.name AS "planName", s.status, s.starts_at AS "startsAt", s.expires_at AS "expiresAt",
                s.reason, s.created_at AS "createdAt", count(*) OVER () AS total
         FROM tenant_subscriptions s
         JOIN subscription_plans p ON p.plan_id = s.plan_id
         JOIN tenants t ON t.tenant_id = s.tenant_id
         WHERE ($1::uuid IS NULL OR s.tenant_id = $1)
           AND ($2::text IS NULL OR s.status = $2)
           AND ($3::text IS NULL OR t.display_name ILIKE '%' || $3 || '%' OR p.name ILIKE '%' || $3 || '%')
         ORDER BY s.created_at DESC LIMIT $4 OFFSET $5`,
        [tenantId ?? null, query.status ?? null, query.search ?? null, limit, offset],
      )
      return { items: rows.map(subscriptionDto), total: number(rows[0]?.total) }
    },

    getSubscription,

    async createSubscription(request: FastifyRequest, reply: FastifyReply, input: CreateSubscriptionInput) {
      sensitiveLimit(request, reply, 'subscription-create')
      const adminIdValue = adminId(request.auth!)
      const startsAt = input.startsAt ? new Date(input.startsAt) : new Date()
      if (Number.isNaN(startsAt.getTime())) fail(400, 'INVALID_DATE', 'تاريخ بدء الاشتراك غير صالح.')
      const plan = await getPlan(input.planId)
      if (plan.status !== 'active') fail(409, 'PLAN_INACTIVE', 'الباقة غير متاحة للاستخدام.')
      const expiresAt = input.expiresAt
        ? new Date(input.expiresAt)
        : new Date(startsAt.getTime() + Math.max(1, plan.trialDays) * 86_400_000)
      if (Number.isNaN(expiresAt.getTime()) || expiresAt <= startsAt) {
        fail(400, 'INVALID_SUBSCRIPTION_WINDOW', 'تاريخ انتهاء الاشتراك يجب أن تكون بعد تاريخ البدء.')
      }
      if (input.status === 'active' && expiresAt.getTime() <= Date.now()) {
        fail(409, 'SUBSCRIPTION_EXPIRED', 'لا يمكن تفعيل اشتراك منتهي.')
      }
      const tenantId = (request.params as { tenantId: string }).tenantId
      return await withPlatformTransaction(pools.platform, async (client) => {
        const tenant = await one<{ status: string }>(
          client,
          'SELECT status FROM tenants WHERE tenant_id = $1 AND deleted_at IS NULL FOR UPDATE',
          [tenantId],
        )
        if (!tenant) fail(404, 'TENANT_NOT_FOUND', 'العيادة غير موجودة.')
        if (tenant.status === 'closed') fail(409, 'INVALID_TENANT_TRANSITION', 'العيادة مغلقة ولا يمكن تغيير اشتراكها.')

        const current = await one<SubscriptionRow>(
          client,
          `SELECT s.subscription_id AS "subscriptionId", s.tenant_id AS "tenantId", s.plan_id AS "planId",
                  p.name AS "planName", s.status, s.starts_at AS "startsAt", s.expires_at AS "expiresAt",
                  s.reason, s.created_at AS "createdAt"
           FROM tenant_subscriptions s JOIN subscription_plans p ON p.plan_id = s.plan_id
           WHERE s.tenant_id = $1 AND s.status IN ('trial', 'active', 'grace') ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE OF s`,
          [tenantId],
        )
        if (current) {
          await client.query(
            `UPDATE tenant_subscriptions SET status = 'cancelled', reason = $2 WHERE subscription_id = $1`,
            [current.subscriptionId, `Superseded: ${input.reason}`],
          )
          await client.query(
            `INSERT INTO subscription_history
               (subscription_id, tenant_id, plan_id, action, from_status, to_status, reason, actor_admin_id, before_json, after_json)
             VALUES ($1, $2, $3, 'subscription_replaced', $4, 'cancelled', $5, $6, $7::jsonb, $8::jsonb)`,
            [
              current.subscriptionId,
              tenantId,
              current.planId,
              current.status,
              input.reason,
              adminIdValue,
              JSON.stringify({ status: current.status, planId: current.planId }),
              JSON.stringify({ status: 'cancelled' }),
            ],
          )
        }
        const created = await one<{ subscriptionId: string }>(
          client,
          `INSERT INTO tenant_subscriptions
             (tenant_id, plan_id, status, starts_at, expires_at, reason, previous_subscription_id, created_by_admin_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING subscription_id AS "subscriptionId"`,
          [
            tenantId,
            input.planId,
            input.status,
            startsAt,
            expiresAt,
            input.reason,
            current?.subscriptionId ?? null,
            adminIdValue,
          ],
        )
        await client.query(
          `INSERT INTO subscription_history
             (subscription_id, tenant_id, plan_id, action, to_status, reason, actor_admin_id, after_json)
           VALUES ($1, $2, $3, 'subscription_created', $4, $5, $6, $7::jsonb)`,
          [
            created!.subscriptionId,
            tenantId,
            input.planId,
            input.status,
            input.reason,
            adminIdValue,
            JSON.stringify({ status: input.status, planId: input.planId, expiresAt }),
          ],
        )
        await insertPlatformAudit(client, {
          adminId: adminIdValue,
          action: 'subscription_created',
          targetType: 'tenant',
          targetId: tenantId,
          reason: input.reason,
          afterJson: { status: input.status, planId: input.planId, expiresAt },
        })
        return created!.subscriptionId
      }).then(async (subscriptionId) => subscriptionDto(await getSubscription(subscriptionId)))
    },

    async changeSubscriptionStatus(
      request: FastifyRequest,
      reply: FastifyReply,
      subscriptionId: string,
      input: ChangeSubscriptionStatusInput,
    ) {
      sensitiveLimit(request, reply, 'subscription-status')
      const adminIdValue = adminId(request.auth!)
      await withPlatformTransaction(pools.platform, async (client) => {
        const row = await getSubscription(subscriptionId, client)
        const source = effectiveSubscriptionStatus(row)
        // An overdue row is already *effectively* expired for API reads, but the
        // stored status still needs one explicit, auditable expiry write. A stale
        // stored `expired -> expired` write remains a meaningless owner action.
        const isDueExpiryWrite = input.status === 'expired' && source === 'expired' && row.status !== 'expired'
        if (!isDueExpiryWrite && !subscriptionTransitions[source]?.includes(input.status)) {
          fail(409, 'INVALID_SUBSCRIPTION_TRANSITION', `لا يمكن تغيير حالة الاشتراك من ${source} إلى ${input.status}.`)
        }
        if (input.status === 'expired' && source !== 'expired') {
          fail(409, 'SUBSCRIPTION_NOT_EXPIRED', 'لم ينتهِ الاشتراك بعد.')
        }
        if (['active', 'grace'].includes(input.status) && new Date(row.expiresAt).getTime() <= Date.now()) {
          fail(409, 'SUBSCRIPTION_EXPIRED', 'لا يمكن تفعيل اشتراك منتهي.')
        }
        await client.query('UPDATE tenant_subscriptions SET status = $2 WHERE subscription_id = $1', [
          subscriptionId,
          input.status,
        ])
        await client.query(
          `INSERT INTO subscription_history
             (subscription_id, tenant_id, plan_id, action, from_status, to_status, reason, actor_admin_id, before_json, after_json)
           VALUES ($1, $2, $3, 'subscription_status_changed', $4, $5, $6, $7, $8::jsonb, $9::jsonb)`,
          [
            subscriptionId,
            row.tenantId,
            row.planId,
            source,
            input.status,
            input.reason,
            adminIdValue,
            JSON.stringify({ status: source }),
            JSON.stringify({ status: input.status }),
          ],
        )
        await insertPlatformAudit(client, {
          adminId: adminIdValue,
          action: 'subscription_status_changed',
          targetType: 'tenant_subscription',
          targetId: subscriptionId,
          reason: input.reason,
          beforeJson: { status: source },
          afterJson: { status: input.status, tenantId: row.tenantId },
        })
      })
      return subscriptionDto(await getSubscription(subscriptionId))
    },

    async tenantSubscriptionHistory(tenantId: string) {
      const tenant = await one<{ tenantId: string }>(
        pools.platform,
        'SELECT tenant_id::text AS "tenantId" FROM tenants WHERE tenant_id = $1 AND deleted_at IS NULL',
        [tenantId],
      )
      if (!tenant) fail(404, 'TENANT_NOT_FOUND', 'العيادة غير موجودة.')
      const rows = await many<{
        historyId: string
        subscriptionId: string | null
        action: string
        fromStatus: string | null
        toStatus: string | null
        reason: string
        createdAt: Date
      }>(
        pools.platform,
        `SELECT history_id AS "historyId", subscription_id::text AS "subscriptionId", action,
                from_status AS "fromStatus", to_status AS "toStatus", reason, created_at AS "createdAt"
         FROM subscription_history WHERE tenant_id = $1 ORDER BY created_at DESC`,
        [tenantId],
      )
      return {
        items: rows.map((row) => ({
          id: row.historyId,
          subscriptionId: row.subscriptionId,
          action: row.action,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          reason: row.reason,
          createdAt: iso(row.createdAt),
        })),
      }
    },

    async subscriptionHistory(subscriptionId: string) {
      await getSubscription(subscriptionId)
      const rows = await many<{
        historyId: string
        action: string
        fromStatus: string | null
        toStatus: string | null
        reason: string
        createdAt: Date
      }>(
        pools.platform,
        `SELECT history_id AS "historyId", action, from_status AS "fromStatus", to_status AS "toStatus",
                reason, created_at AS "createdAt"
         FROM subscription_history WHERE subscription_id = $1 ORDER BY created_at DESC`,
        [subscriptionId],
      )
      return {
        items: rows.map((row) => ({
          id: row.historyId,
          action: row.action,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          reason: row.reason,
          createdAt: iso(row.createdAt),
        })),
      }
    },

    async listUsers(query: {
      page: number
      pageSize: number
      search?: string
      status?: string
      scope?: string
      tenantId?: string
    }) {
      const { limit, offset } = pagination(query)
      const rows = await many<UserRow>(
        pools.platform,
        `SELECT user_id AS "userId", full_name AS "fullName", primary_email AS "primaryEmail",
                primary_phone_e164 AS "primaryPhoneE164", status, mfa_enabled AS "mfaEnabled",
                scope, platform_role_name AS "platformRoleName", tenant_count AS "tenantCount",
                created_at AS "createdAt", total_count AS "totalCount"
         FROM app.platform_list_users($1, $2, $3, $4, $5, $6)`,
        [
          query.search ?? null,
          query.scope ?? 'all',
          query.status ?? null,
          query.tenantId ?? null,
          limit,
          offset,
        ],
      )
      return { items: rows.map(userDto), total: number(rows[0]?.totalCount) }
    },

    getUser,

    async changeUserStatus(
      request: FastifyRequest,
      reply: FastifyReply,
      userId: string,
      input: ChangeUserStatusInput,
    ) {
      sensitiveLimit(request, reply, 'user-status')
      const adminIdValue = adminId(request.auth!)
      if (request.auth!.userId === userId) {
        fail(409, 'USER_STATUS_FORBIDDEN', 'لا يمكن تغيير حالة حسابك الحالي.')
      }
      try {
        await withPlatformTransaction(pools.platform, async (client) => {
          await client.query('SELECT app.platform_set_user_status($1, $2, $3, $4)', [
            userId,
            input.status,
            input.reason,
            adminIdValue,
          ])
          if (input.status === 'suspended') await revokeSessionsInTransaction(client, userId)
          await insertPlatformAudit(client, {
            adminId: adminIdValue,
            action: input.status === 'suspended' ? 'account_suspended' : 'account_activated',
            targetType: 'user',
            targetId: userId,
            reason: input.reason,
            afterJson: { status: input.status },
          })
        }, adminIdValue)
      } catch (error) {
        return mapWriteError(error, 'USER_STATUS_FORBIDDEN', 'لا يمكن تنفيذ تغيير حالة هذا الحساب.')
      }
      return await getUser(userId)
    },

    async audit(query: { page: number; pageSize: number; search?: string }) {
      const { limit, offset } = pagination(query)
      const rows = await many<AuditRow>(
        pools.platform,
        `SELECT a.audit_id AS "auditId", a.action, a.target_type AS "targetType", a.target_id AS "targetId",
                a.reason, u.full_name AS "actorName", a.created_at AS "createdAt", count(*) OVER () AS total
         FROM platform_audit_logs a
         LEFT JOIN platform_admins pa ON pa.platform_admin_id = a.admin_id
         LEFT JOIN users u ON u.user_id = pa.user_id
         WHERE ($1::text IS NULL OR a.action ILIKE '%' || $1 || '%' OR a.target_type ILIKE '%' || $1 || '%'
                OR a.target_id ILIKE '%' || $1 || '%')
         ORDER BY a.created_at DESC LIMIT $2 OFFSET $3`,
        [query.search ?? null, limit, offset],
      )
      return {
        items: rows.map((row) => ({
          id: row.auditId,
          action: row.action,
          targetType: row.targetType,
          targetId: row.targetId,
          actorName: row.actorName ?? 'نظام المنصة',
          reason: row.reason,
          createdAt: iso(row.createdAt),
        })),
        total: number(rows[0]?.total),
      }
    },
  }
}

export type PlatformService = ReturnType<typeof createPlatformService>
