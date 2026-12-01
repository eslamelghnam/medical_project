import type { Pool, PoolClient, QueryResultRow } from 'pg'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import { withTenantTransaction } from '../db/client.js'
import { AppError, zodFieldErrors } from '../lib/errors.js'
import { hashIp, hmacHex, normalizeIdentifier, randomToken, tokenHash } from '../lib/crypto.js'
import { hashPassword, passwordPolicy } from '../lib/password.js'
import type {
  ActivateStaffInput,
  AssignInput,
  ChangeBranchStatusInput,
  ChangeDepartmentStatusInput,
  ChangeStaffStatusInput,
  CreateBranchInput,
  CreateDepartmentInput,
  CreateDoctorInput,
  CreateInvitationInput,
  PermissionOverrideInput,
  RemovePermissionOverrideInput,
  RevokeStaffInput,
  TenantListQuery,
  UpdateBranchInput,
  UpdateDepartmentInput,
  UpdateDoctorInput,
  UpdateSettingsInput,
  UpdateStaffInput,
} from '../schemas/tenant.js'

type Queryable = Pool | PoolClient

type ClinicActor = {
  userId: string
  tenantId: string
  roleName: string
  permissions: string[]
}

type TenantRow = {
  displayName: string
  slug: string
  status: string
  defaultTimezone: string
  defaultCurrency: string
  countryCode: string | null
}

type BranchRow = {
  branchId: string
  name: string
  code: string | null
  address: string | null
  phone: string | null
  isMain: boolean
  status: string
  createdAt: Date
  updatedAt: Date
  total?: string
}

type DepartmentRow = {
  departmentId: string
  branchId: string | null
  branchName: string | null
  name: string
  description: string | null
  status: string
  createdAt: Date
  updatedAt: Date
  total?: string
}

type StaffRow = {
  membershipId: string
  userId: string
  roleId?: string
  fullName: string
  email: string | null
  phone: string | null
  roleName: string
  branchId: string | null
  branchName: string | null
  departmentId: string | null
  departmentName: string | null
  jobTitle: string | null
  status: string
  mfaEnabled: boolean
  acceptedAt: Date | null
  revokedAt: Date | null
  createdAt: Date
  totalCount?: string | number
}

type DoctorRow = {
  doctorId: string
  userId: string | null
  userName: string | null
  branchId: string | null
  branchName: string | null
  departmentId: string | null
  departmentName: string | null
  licenseNumber: string | null
  displayName: string
  bio: string | null
  status: string
  createdAt: Date
  updatedAt: Date
  total?: string
}

type AuditRow = {
  auditId: string
  action: string
  entityType: string
  entityId: string | null
  reason: string | null
  actorId: string | null
  actorName?: string | null
  createdAt: Date
  total?: string
}

type StaffMutationInput = {
  role?: UpdateStaffInput['role']
  branchId?: UpdateStaffInput['branchId']
  departmentId?: UpdateStaffInput['departmentId']
  jobTitle?: UpdateStaffInput['jobTitle']
  status?: ChangeStaffStatusInput['status']
  reason: string
}

const sensitiveBuckets = new Map<string, { count: number; resetAt: number }>()
const roleRanks: Record<string, number> = {
  accountant: 1,
  nurse: 1,
  receptionist: 2,
  doctor: 3,
  tenant_owner: 4,
}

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
    if (
      /already has|already exists|not available|permission is required|invalid tenant context|activation|invited membership/i.test(
        message,
      )
    ) {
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

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function number(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  return typeof value === 'number' ? value : Number(value)
}

function jsonObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function pagination(query: { page: number; pageSize: number }) {
  return { limit: query.pageSize, offset: (query.page - 1) * query.pageSize }
}

function actor(request: FastifyRequest): ClinicActor {
  const auth = request.auth
  if (!auth?.tenant) fail(403, 'TENANT_FORBIDDEN', 'لا تملك صلاحية الوصول إلى هذه العيادة.')
  return {
    userId: auth.userId,
    tenantId: auth.tenant.membership.tenantId,
    roleName: auth.tenant.membership.roleName,
    permissions: auth.tenant.permissions,
  }
}

function sensitiveLimit(request: FastifyRequest, reply: FastifyReply, action: string, max = 30): void {
  const key = `${action}:${hashIp(request.ip, 'clinic-sensitive')}`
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

async function withPlatformTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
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

function requestMeta(request: FastifyRequest, config: AuthContext['config']) {
  return {
    requestId: (request as { requestId?: string }).requestId ?? null,
    ipHash: hashIp(request.ip, config.SESSION_PEPPER),
  }
}

async function insertAudit(
  client: PoolClient,
  input: {
    tenantId: string
    actorId: string | null
    action: string
    entityType: string
    entityId?: string | null
    reason: string
    beforeJson?: unknown
    afterJson?: unknown
    requestId?: string | null
    ipHash?: string | null
  },
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (
       tenant_id, user_id, action, entity_type, entity_id, before_json, after_json,
       reason, request_id, ip_hash, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, now())`,
    [
      input.tenantId,
      input.actorId,
      input.action,
      input.entityType,
      input.entityId ?? null,
      input.beforeJson === undefined ? null : JSON.stringify(input.beforeJson),
      input.afterJson === undefined ? null : JSON.stringify(input.afterJson),
      input.reason,
      input.requestId ?? null,
      input.ipHash ?? null,
    ],
  )
}

type UserInfo = {
  userId: string
  fullName: string
  email: string | null
  phone: string | null
  mfaEnabled: boolean
}

async function userMap(pool: Pool, userIds: string[]): Promise<Map<string, UserInfo>> {
  const uniqueIds = [...new Set(userIds)]
  if (uniqueIds.length === 0) return new Map()
  const rows = await many<UserInfo>(
    pool,
    `SELECT user_id::text AS "userId", full_name AS "fullName", primary_email::text AS email,
            primary_phone_e164 AS phone, (mfa_enabled_at IS NOT NULL) AS "mfaEnabled"
       FROM users WHERE user_id = ANY($1::uuid[])`,
    [uniqueIds],
  )
  return new Map(rows.map((row) => [row.userId, row]))
}

async function enrichStaff(pool: Pool, rows: StaffRow[]): Promise<StaffRow[]> {
  const users = await userMap(
    pool,
    rows.map((row) => row.userId),
  )
  return rows.map((row) => {
    const info = users.get(row.userId)
    return {
      ...row,
      fullName: info?.fullName ?? '',
      email: info?.email ?? null,
      phone: info?.phone ?? null,
      mfaEnabled: info?.mfaEnabled ?? false,
    }
  })
}

async function enrichDoctors(pool: Pool, rows: DoctorRow[]): Promise<DoctorRow[]> {
  const userIds = rows.map((row) => row.userId).filter((value): value is string => Boolean(value))
  const users = await userMap(pool, userIds)
  return rows.map((row) => ({
    ...row,
    userName: row.userId ? (users.get(row.userId)?.fullName ?? null) : null,
  }))
}

async function tenantProfile(pool: Pool, tenantId: string): Promise<TenantRow> {
  const row = await one<TenantRow>(
    pool,
    `SELECT display_name AS "displayName", slug, status, default_timezone AS "defaultTimezone",
            default_currency AS "defaultCurrency", country_code AS "countryCode"
       FROM tenants WHERE tenant_id = $1 AND deleted_at IS NULL`,
    [tenantId],
  )
  if (!row) fail(404, 'TENANT_NOT_FOUND', 'العيادة غير موجودة.')
  return row
}

async function assertEntitlement(client: PoolClient, pool: Pool, tenantId: string, code: 'branches' | 'staff' | 'doctors') {
  const subscription = await one<{ limitsJson: unknown; status: string; expiresAt: Date }>(
    pool,
    `SELECT ts.status, ts.expires_at AS "expiresAt", sp.limits_json AS "limitsJson"
       FROM tenant_subscriptions ts
       JOIN subscription_plans sp ON sp.plan_id = ts.plan_id
      WHERE ts.tenant_id = $1 AND ts.status IN ('trial', 'active', 'grace')
      ORDER BY ts.created_at DESC LIMIT 1`,
    [tenantId],
  )
  if (!subscription || new Date(subscription.expiresAt).getTime() <= Date.now()) {
    fail(409, 'SUBSCRIPTION_REQUIRED', 'لا يوجد اشتراك صالح لهذه العيادة.')
  }
  const limit = jsonObject(subscription.limitsJson)[code]
  if (typeof limit !== 'number') return
  const counts: Record<typeof code, string> = {
    branches: 'SELECT count(*)::int AS total FROM branches WHERE tenant_id = $1 AND deleted_at IS NULL',
    staff: "SELECT count(*)::int AS total FROM tenant_memberships WHERE tenant_id = $1 AND status = 'active'",
    doctors:
      "SELECT count(*)::int AS total FROM doctors WHERE tenant_id = $1 AND deleted_at IS NULL AND status = 'active'",
  }
  const current = await one<{ total: number }>(client, counts[code], [tenantId])
  if (number(current?.total) >= limit) {
    fail(409, 'ENTITLEMENT_LIMIT_REACHED', 'تم بلوغ الحد المسموح به في باقة العيادة.')
  }
}

async function assertBranch(client: PoolClient, tenantId: string, branchId: string | null | undefined) {
  if (!branchId) return null
  const row = await one<{ branchId: string; name: string }>(
    client,
    `SELECT branch_id AS "branchId", name FROM branches
      WHERE tenant_id = $1 AND branch_id = $2 AND deleted_at IS NULL AND status = 'active'`,
    [tenantId, branchId],
  )
  if (!row) fail(400, 'INVALID_BRANCH_REFERENCE', 'الفرع المحدد غير صالح أو غير نشط.')
  return row
}

async function assertDepartment(
  client: PoolClient,
  tenantId: string,
  departmentId: string | null | undefined,
  branchId?: string | null,
) {
  if (!departmentId) return null
  const row = await one<{ departmentId: string; name: string; branchId: string | null }>(
    client,
    `SELECT department_id AS "departmentId", name, branch_id AS "branchId"
       FROM departments
      WHERE tenant_id = $1 AND department_id = $2 AND deleted_at IS NULL AND status = 'active'`,
    [tenantId, departmentId],
  )
  if (!row) fail(400, 'INVALID_DEPARTMENT_REFERENCE', 'القسم المحدد غير صالح أو غير نشط.')
  if (branchId && row.branchId && row.branchId !== branchId) {
    fail(400, 'INVALID_DEPARTMENT_REFERENCE', 'القسم المحدد لا يتبع الفرع المختار.')
  }
  return row
}

function assertRoleAssignment(currentRole: string, targetRole: string) {
  if ((roleRanks[targetRole] ?? 0) > (roleRanks[currentRole] ?? 0)) {
    fail(403, 'PRIVILEGE_ESCALATION', 'لا يمكنك منح دور أعلى من دورك.')
  }
}

function branchDto(row: BranchRow) {
  return {
    id: row.branchId,
    name: row.name,
    code: row.code,
    address: row.address,
    phone: row.phone,
    isMain: row.isMain,
    status: row.status,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  }
}

function departmentDto(row: DepartmentRow) {
  return {
    id: row.departmentId,
    name: row.name,
    description: row.description,
    branchId: row.branchId,
    branchName: row.branchName,
    status: row.status,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  }
}

function staffDto(row: StaffRow) {
  return {
    membershipId: row.membershipId,
    userId: row.userId,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    role: row.roleName,
    branchId: row.branchId,
    branchName: row.branchName,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    jobTitle: row.jobTitle,
    status: row.status,
    mfaEnabled: row.mfaEnabled,
    acceptedAt: iso(row.acceptedAt),
    revokedAt: iso(row.revokedAt),
    createdAt: iso(row.createdAt),
  }
}

function doctorDto(row: DoctorRow) {
  return {
    id: row.doctorId,
    userId: row.userId,
    userName: row.userName,
    branchId: row.branchId,
    branchName: row.branchName,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    licenseNumber: row.licenseNumber,
    displayName: row.displayName,
    bio: row.bio,
    status: row.status,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  }
}

export function createClinicService(context: AuthContext) {
  const { pools, config } = context

  async function getSettings(request: FastifyRequest) {
    const current = actor(request)
    const profile = await tenantProfile(pools.platform, current.tenantId)
    const settings = await withTenantTransaction(pools.tenant, current.tenantId, (client) =>
      one<{ settingsJson: unknown }>(
        client,
        'SELECT settings_json AS "settingsJson" FROM clinic_settings WHERE tenant_id = $1 AND branch_id IS NULL',
        [current.tenantId],
      ),
    )
    const stored = jsonObject(settings?.settingsJson)
    return {
      profile: {
        displayName: profile.displayName,
        slug: profile.slug,
        status: profile.status,
        timezone: profile.defaultTimezone,
        currencyCode: profile.defaultCurrency,
        countryCode: profile.countryCode,
      },
      contact: stored.contact ?? null,
      workingHours: stored.workingHours ?? [],
      preferences: stored.preferences ?? null,
      branding: {
        logoUrl: (stored.contact as Record<string, unknown> | undefined)?.logoUrl ?? null,
        brandColor: (stored.contact as Record<string, unknown> | undefined)?.brandColor ?? null,
      },
    }
  }

  async function updateSettings(request: FastifyRequest, input: UpdateSettingsInput) {
    const current = actor(request)
    const profile = await tenantProfile(pools.platform, current.tenantId)
    const meta = requestMeta(request, config)
    try {
      await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
        const before = await one<{ settingsJson: unknown }>(
          client,
          'SELECT settings_json AS "settingsJson" FROM clinic_settings WHERE tenant_id = $1 AND branch_id IS NULL',
          [current.tenantId],
        )
        const nextProfile = {
          displayName: input.displayName ?? profile.displayName,
          timezone: input.timezone ?? profile.defaultTimezone,
          currencyCode: input.currencyCode ?? profile.defaultCurrency,
          countryCode: input.countryCode !== undefined ? input.countryCode : profile.countryCode,
        }
        await client.query(
          `SELECT app.tenant_update_profile($1, $2, $3, $4, $5, $6, $7)`,
          [
            current.tenantId,
            nextProfile.displayName,
            nextProfile.timezone,
            nextProfile.currencyCode,
            nextProfile.countryCode ?? null,
            current.userId,
            input.reason,
          ],
        )
        const patch: Record<string, unknown> = {}
        if (input.contact !== undefined) {
          if (input.contact === null) {
            patch.contact = null
          } else {
            const mergedContact = { ...jsonObject(jsonObject(before?.settingsJson).contact) }
            for (const [key, value] of Object.entries(input.contact)) {
              if (value === null) delete mergedContact[key]
              else mergedContact[key] = value
            }
            patch.contact = mergedContact
          }
        }
        if (input.workingHours !== undefined) patch.workingHours = input.workingHours
        if (input.preferences !== undefined) patch.preferences = input.preferences
        if (Object.keys(patch).length > 0) {
          await client.query(
            `UPDATE clinic_settings SET settings_json = settings_json || $2::jsonb, updated_at = now()
              WHERE tenant_id = $1 AND branch_id IS NULL`,
            [current.tenantId, JSON.stringify(patch)],
          )
        }
        const after = await one<{ settingsJson: unknown }>(
          client,
          'SELECT settings_json AS "settingsJson" FROM clinic_settings WHERE tenant_id = $1 AND branch_id IS NULL',
          [current.tenantId],
        )
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'clinic_settings_updated',
          entityType: 'clinic_settings',
          entityId: null,
          reason: input.reason,
          beforeJson: { profile, settings: jsonObject(before?.settingsJson) },
          afterJson: {
            profile: nextProfile,
            settings: jsonObject(after?.settingsJson),
          },
          requestId: meta.requestId,
          ipHash: meta.ipHash,
        })
      })
      return getSettings(request)
    } catch (error) {
      return mapWriteError(error, 'SETTINGS_CONFLICT', 'تعذر حفظ إعدادات العيادة.')
    }
  }

  async function listBranches(query: TenantListQuery, request: FastifyRequest) {
    const current = actor(request)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['b.tenant_id = $1', 'b.deleted_at IS NULL']
      const params: unknown[] = [current.tenantId]
      if (query.search) {
        params.push(`%${query.search}%`)
        clauses.push(`(b.name ILIKE $${params.length} OR b.code ILIKE $${params.length})`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`b.status = $${params.length}`)
      }
      const sort =
        query.sort === 'status'
          ? 'b.status ASC, b.name ASC'
          : query.sort === 'created'
            ? 'b.created_at DESC'
            : 'b.name ASC'
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const rows = await many<BranchRow>(
        client,
        `SELECT b.branch_id AS "branchId", b.name, b.code, b.address, b.phone, b.is_main AS "isMain",
                b.status, b.created_at AS "createdAt", b.updated_at AS "updatedAt",
                count(*) OVER () AS total
           FROM branches b WHERE ${clauses.join(' AND ')}
          ORDER BY ${sort} LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      return {
        items: rows.map(branchDto),
        page: query.page,
        pageSize: query.pageSize,
        total: rows.length ? number(rows[0]!.total) : 0,
      }
    })
  }

  async function getBranch(id: string, request: FastifyRequest) {
    const current = actor(request)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const row = await one<BranchRow>(
        client,
        `SELECT branch_id AS "branchId", name, code, address, phone, is_main AS "isMain", status,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM branches WHERE tenant_id = $1 AND branch_id = $2 AND deleted_at IS NULL`,
        [current.tenantId, id],
      )
      if (!row) fail(404, 'BRANCH_NOT_FOUND', 'الفرع غير موجود.')
      const departments = await many<DepartmentRow>(
        client,
        `SELECT department_id AS "departmentId", name, description, branch_id AS "branchId", status,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM departments WHERE tenant_id = $1 AND branch_id = $2 AND deleted_at IS NULL
          ORDER BY name`,
        [current.tenantId, id],
      )
      const staffCount = await one<{ total: string }>(
        client,
        `SELECT count(*)::text AS total FROM tenant_memberships
          WHERE tenant_id = $1 AND branch_id = $2 AND status = 'active'`,
        [current.tenantId, id],
      )
      return { ...branchDto(row), departments: departments.map(departmentDto), staffCount: number(staffCount?.total) }
    })
  }

  async function createBranch(request: FastifyRequest, input: CreateBranchInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    try {
      return await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
        await assertEntitlement(client, pools.platform, current.tenantId, 'branches')
        const row = await one<BranchRow>(
          client,
          `INSERT INTO branches (tenant_id, name, code, address, phone, status, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, 'active', $6, $6)
           RETURNING branch_id AS "branchId", name, code, address, phone, is_main AS "isMain",
                     status, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [current.tenantId, input.name, input.code, input.address ?? null, input.phone ?? null, current.userId],
        )
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'branch_created',
          entityType: 'branch',
          entityId: row!.branchId,
          reason: input.reason,
          afterJson: branchDto(row!),
          requestId: meta.requestId,
          ipHash: meta.ipHash,
        })
        return branchDto(row!)
      })
    } catch (error) {
      return mapWriteError(error, 'BRANCH_CONFLICT', 'يوجد فرع بنفس الاسم أو المعرّف في هذه العيادة.')
    }
  }

  async function updateBranch(request: FastifyRequest, id: string, input: UpdateBranchInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    try {
      return await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
        const before = await one<BranchRow>(
          client,
          `SELECT branch_id AS "branchId", name, code, address, phone, is_main AS "isMain", status,
                  created_at AS "createdAt", updated_at AS "updatedAt"
             FROM branches WHERE tenant_id = $1 AND branch_id = $2 AND deleted_at IS NULL`,
          [current.tenantId, id],
        )
        if (!before) fail(404, 'BRANCH_NOT_FOUND', 'الفرع غير موجود.')
        if (before.isMain && input.code && input.code !== before.code) {
          fail(409, 'MAIN_BRANCH_PROTECTED', 'لا يمكن تغيير معرّف الفرع الرئيسي.')
        }
        const row = await one<BranchRow>(
          client,
          `UPDATE branches
              SET name = $3, code = $4, address = $5, phone = $6, updated_by = $7, updated_at = now()
            WHERE tenant_id = $1 AND branch_id = $2 AND deleted_at IS NULL
            RETURNING branch_id AS "branchId", name, code, address, phone, is_main AS "isMain",
                      status, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [
            current.tenantId,
            id,
            input.name ?? before.name,
            input.code ?? before.code,
            input.address !== undefined ? input.address : before.address,
            input.phone !== undefined ? input.phone : before.phone,
            current.userId,
          ],
        )
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'branch_updated',
          entityType: 'branch',
          entityId: id,
          reason: input.reason,
          beforeJson: branchDto(before),
          afterJson: branchDto(row!),
          requestId: meta.requestId,
          ipHash: meta.ipHash,
        })
        return branchDto(row!)
      })
    } catch (error) {
      return mapWriteError(error, 'BRANCH_CONFLICT', 'يوجد فرع بنفس الاسم أو المعرّف في هذه العيادة.')
    }
  }

  async function changeBranchStatus(request: FastifyRequest, id: string, input: ChangeBranchStatusInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await one<BranchRow>(
        client,
        `SELECT branch_id AS "branchId", name, code, is_main AS "isMain", status
           FROM branches WHERE tenant_id = $1 AND branch_id = $2 AND deleted_at IS NULL`,
        [current.tenantId, id],
      )
      if (!before) fail(404, 'BRANCH_NOT_FOUND', 'الفرع غير موجود.')
      if (before.isMain && input.status === 'closed') {
        fail(409, 'MAIN_BRANCH_PROTECTED', 'لا يمكن إيقاف الفرع الرئيسي.')
      }
      if (before.status === input.status) {
        fail(409, 'INVALID_BRANCH_TRANSITION', 'الفرع على هذه الحالة بالفعل.')
      }
      const row = await one<BranchRow>(
        client,
        `UPDATE branches SET status = $3, updated_by = $4, updated_at = now()
          WHERE tenant_id = $1 AND branch_id = $2
          RETURNING branch_id AS "branchId", name, code, address, phone, is_main AS "isMain",
                    status, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [current.tenantId, id, input.status, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: input.status === 'closed' ? 'branch_deactivated' : 'branch_activated',
        entityType: 'branch',
        entityId: id,
        reason: input.reason,
        beforeJson: { status: before.status },
        afterJson: { status: row!.status },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
      return branchDto(row!)
    })
  }

  async function assignDepartmentToBranch(request: FastifyRequest, branchId: string, input: AssignInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const branch = await one<{ branchId: string; name: string }>(
        client,
        `SELECT branch_id AS "branchId", name FROM branches
          WHERE tenant_id = $1 AND branch_id = $2 AND deleted_at IS NULL AND status = 'active'`,
        [current.tenantId, branchId],
      )
      if (!branch) fail(400, 'INVALID_BRANCH_REFERENCE', 'الفرع المحدد غير صالح أو غير نشط.')
      const before = await one<DepartmentRow>(
        client,
        `SELECT department_id AS "departmentId", name, branch_id AS "branchId", description, status,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM departments WHERE tenant_id = $1 AND department_id = $2 AND deleted_at IS NULL`,
        [current.tenantId, input.id],
      )
      if (!before) fail(404, 'DEPARTMENT_NOT_FOUND', 'القسم غير موجود.')
      if (before.status !== 'active') fail(409, 'DEPARTMENT_INACTIVE', 'لا يمكن إسناد قسم غير نشط.')
      const row = await one<DepartmentRow>(
        client,
        `UPDATE departments SET branch_id = $3, updated_by = $4, updated_at = now()
          WHERE tenant_id = $1 AND department_id = $2
          RETURNING department_id AS "departmentId", name, branch_id AS "branchId", description, status,
                    created_at AS "createdAt", updated_at AS "updatedAt"`,
        [current.tenantId, input.id, branchId, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'department_assigned_to_branch',
        entityType: 'department',
        entityId: input.id,
        reason: input.reason,
        beforeJson: { branchId: before.branchId },
        afterJson: { branchId: row!.branchId, branchName: branch.name },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
      return departmentDto(row!)
    })
  }

  async function assignStaffToBranch(request: FastifyRequest, branchId: string, input: AssignInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertBranch(client, current.tenantId, branchId)
      const before = await one<StaffRow>(
        client,
        `SELECT m.membership_id AS "membershipId", m.user_id AS "userId", m.branch_id AS "branchId",
                m.status
           FROM tenant_memberships m
          WHERE m.tenant_id = $1 AND m.membership_id = $2`,
        [current.tenantId, input.id],
      )
      if (!before) fail(404, 'STAFF_NOT_FOUND', 'الموظف غير موجود في هذه العيادة.')
      if (before.status !== 'active') fail(409, 'STAFF_INACTIVE', 'لا يمكن إسناد عضوية غير نشطة.')
      const row = await one<StaffRow>(
        client,
        `UPDATE tenant_memberships SET branch_id = $3, updated_at = now()
          WHERE tenant_id = $1 AND membership_id = $2
          RETURNING membership_id AS "membershipId", user_id AS "userId", branch_id AS "branchId", status`,
        [current.tenantId, input.id, branchId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'staff_assigned_to_branch',
        entityType: 'membership',
        entityId: input.id,
        reason: input.reason,
        beforeJson: { branchId: before.branchId },
        afterJson: { branchId: row!.branchId },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
      return { membershipId: row!.membershipId, branchId: row!.branchId }
    })
  }

  async function listDepartments(query: TenantListQuery, request: FastifyRequest) {
    const current = actor(request)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['d.tenant_id = $1', 'd.deleted_at IS NULL']
      const params: unknown[] = [current.tenantId]
      if (query.search) {
        params.push(`%${query.search}%`)
        clauses.push(`d.name ILIKE $${params.length}`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`d.status = $${params.length}`)
      }
      if (query.branchId) {
        params.push(query.branchId)
        clauses.push(`d.branch_id = $${params.length}`)
      }
      const sort = query.sort === 'created' ? 'd.created_at DESC' : 'd.name ASC'
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const rows = await many<DepartmentRow>(
        client,
        `SELECT d.department_id AS "departmentId", d.name, d.description, d.branch_id AS "branchId",
                b.name AS "branchName", d.status, d.created_at AS "createdAt", d.updated_at AS "updatedAt",
                count(*) OVER () AS total
           FROM departments d LEFT JOIN branches b ON b.branch_id = d.branch_id
          WHERE ${clauses.join(' AND ')} ORDER BY ${sort}
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      return {
        items: rows.map(departmentDto),
        page: query.page,
        pageSize: query.pageSize,
        total: rows.length ? number(rows[0]!.total) : 0,
      }
    })
  }

  async function getDepartment(id: string, request: FastifyRequest) {
    const current = actor(request)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const row = await one<DepartmentRow>(
        client,
        `SELECT d.department_id AS "departmentId", d.name, d.description, d.branch_id AS "branchId",
                b.name AS "branchName", d.status, d.created_at AS "createdAt", d.updated_at AS "updatedAt"
           FROM departments d LEFT JOIN branches b ON b.branch_id = d.branch_id
          WHERE d.tenant_id = $1 AND d.department_id = $2 AND d.deleted_at IS NULL`,
        [current.tenantId, id],
      )
      if (!row) fail(404, 'DEPARTMENT_NOT_FOUND', 'القسم غير موجود.')
      return departmentDto(row)
    })
  }

  async function createDepartment(request: FastifyRequest, input: CreateDepartmentInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    try {
      return await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
        await assertBranch(client, current.tenantId, input.branchId)
        const row = await one<DepartmentRow>(
          client,
          `INSERT INTO departments (tenant_id, branch_id, name, description, status, created_by, updated_by)
           VALUES ($1, $2, $3, $4, 'active', $5, $5)
           RETURNING department_id AS "departmentId", branch_id AS "branchId", name, description, status,
                     created_at AS "createdAt", updated_at AS "updatedAt"`,
          [current.tenantId, input.branchId ?? null, input.name, input.description ?? null, current.userId],
        )
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'department_created',
          entityType: 'department',
          entityId: row!.departmentId,
          reason: input.reason,
          afterJson: departmentDto(row!),
          requestId: meta.requestId,
          ipHash: meta.ipHash,
        })
        return departmentDto(row!)
      })
    } catch (error) {
      return mapWriteError(error, 'DEPARTMENT_CONFLICT', 'يوجد قسم بنفس الاسم في هذا الفرع.')
    }
  }

  async function updateDepartment(request: FastifyRequest, id: string, input: UpdateDepartmentInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    try {
      return await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
        const before = await one<DepartmentRow>(
          client,
          `SELECT department_id AS "departmentId", branch_id AS "branchId", name, description, status,
                  created_at AS "createdAt", updated_at AS "updatedAt"
             FROM departments WHERE tenant_id = $1 AND department_id = $2 AND deleted_at IS NULL`,
          [current.tenantId, id],
        )
        if (!before) fail(404, 'DEPARTMENT_NOT_FOUND', 'القسم غير موجود.')
        const nextBranchId = input.branchId !== undefined ? input.branchId : before.branchId
        await assertBranch(client, current.tenantId, nextBranchId)
        const row = await one<DepartmentRow>(
          client,
          `UPDATE departments
              SET name = $3, branch_id = $4, description = $5, updated_by = $6, updated_at = now()
            WHERE tenant_id = $1 AND department_id = $2 AND deleted_at IS NULL
            RETURNING department_id AS "departmentId", branch_id AS "branchId", name, description, status,
                      created_at AS "createdAt", updated_at AS "updatedAt"`,
          [
            current.tenantId,
            id,
            input.name ?? before.name,
            nextBranchId ?? null,
            input.description !== undefined ? input.description : before.description,
            current.userId,
          ],
        )
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'department_updated',
          entityType: 'department',
          entityId: id,
          reason: input.reason,
          beforeJson: departmentDto(before),
          afterJson: departmentDto(row!),
          requestId: meta.requestId,
          ipHash: meta.ipHash,
        })
        return departmentDto(row!)
      })
    } catch (error) {
      return mapWriteError(error, 'DEPARTMENT_CONFLICT', 'يوجد قسم بنفس الاسم في هذا الفرع.')
    }
  }

  async function changeDepartmentStatus(request: FastifyRequest, id: string, input: ChangeDepartmentStatusInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await one<DepartmentRow>(
        client,
        `SELECT department_id AS "departmentId", name, status FROM departments
          WHERE tenant_id = $1 AND department_id = $2 AND deleted_at IS NULL`,
        [current.tenantId, id],
      )
      if (!before) fail(404, 'DEPARTMENT_NOT_FOUND', 'القسم غير موجود.')
      if (before.status === input.status) fail(409, 'INVALID_DEPARTMENT_TRANSITION', 'القسم على هذه الحالة بالفعل.')
      const row = await one<DepartmentRow>(
        client,
        `UPDATE departments SET status = $3, updated_by = $4, updated_at = now()
          WHERE tenant_id = $1 AND department_id = $2
          RETURNING department_id AS "departmentId", branch_id AS "branchId", name, description, status,
                    created_at AS "createdAt", updated_at AS "updatedAt"`,
        [current.tenantId, id, input.status, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: input.status === 'closed' ? 'department_deactivated' : 'department_activated',
        entityType: 'department',
        entityId: id,
        reason: input.reason,
        beforeJson: { status: before.status },
        afterJson: { status: row!.status },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
      return departmentDto(row!)
    })
  }

  async function listStaff(query: TenantListQuery, request: FastifyRequest) {
    const current = actor(request)
    let matchingUserIds: string[] | null = null
    if (query.search) {
      const matches = await many<{ userId: string }>(
        pools.platform,
        `SELECT user_id::text AS "userId" FROM users
          WHERE full_name ILIKE $1 OR primary_email::text ILIKE $1`,
        [`%${query.search}%`],
      )
      matchingUserIds = matches.map((row) => row.userId)
      if (matchingUserIds.length === 0) {
        return { items: [], page: query.page, pageSize: query.pageSize, total: 0 }
      }
    }

    const rows = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['m.tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (matchingUserIds) {
        params.push(matchingUserIds)
        clauses.push(`m.user_id = ANY($${params.length}::uuid[])`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`m.status = $${params.length}`)
      }
      if (query.role) {
        params.push(query.role)
        clauses.push(`r.name = $${params.length}`)
      }
      if (query.branchId) {
        params.push(query.branchId)
        clauses.push(`m.branch_id = $${params.length}`)
      }
      if (query.departmentId) {
        params.push(query.departmentId)
        clauses.push(`m.department_id = $${params.length}`)
      }
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      return many<StaffRow>(
        client,
        `SELECT m.membership_id AS "membershipId", m.user_id AS "userId", r.name AS "roleName",
                m.branch_id AS "branchId", b.name AS "branchName", m.department_id AS "departmentId",
                d.name AS "departmentName", m.job_title AS "jobTitle", m.status,
                m.accepted_at AS "acceptedAt", m.revoked_at AS "revokedAt", m.created_at AS "createdAt",
                count(*) OVER () AS "totalCount"
           FROM tenant_memberships m
           JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant'
           LEFT JOIN branches b ON b.branch_id = m.branch_id
           LEFT JOIN departments d ON d.department_id = m.department_id
          WHERE ${clauses.join(' AND ')} ORDER BY m.created_at DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
    })
    const enriched = await enrichStaff(pools.platform, rows)
    if (query.sort !== 'created') {
      enriched.sort((left, right) => left.fullName.localeCompare(right.fullName, 'ar'))
    }
    return {
      items: enriched.map(staffDto),
      page: query.page,
      pageSize: query.pageSize,
      total: rows.length ? number(rows[0]!.totalCount) : 0,
    }
  }

  async function getStaff(id: string, request: FastifyRequest) {
    const current = actor(request)
    const detail = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const row = await one<StaffRow>(
        client,
        `SELECT m.membership_id AS "membershipId", m.user_id AS "userId", r.name AS "roleName",
                m.branch_id AS "branchId", b.name AS "branchName", m.department_id AS "departmentId",
                d.name AS "departmentName", m.job_title AS "jobTitle", m.status,
                m.accepted_at AS "acceptedAt", m.revoked_at AS "revokedAt", m.created_at AS "createdAt"
           FROM tenant_memberships m
           JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant'
           LEFT JOIN branches b ON b.branch_id = m.branch_id
           LEFT JOIN departments d ON d.department_id = m.department_id
          WHERE m.tenant_id = $1 AND m.membership_id = $2`,
        [current.tenantId, id],
      )
      if (!row) fail(404, 'STAFF_NOT_FOUND', 'الموظف غير موجود في هذه العيادة.')
      const overrides = await many<{ code: string; effect: string }>(
        client,
        `SELECT p.code, o.effect FROM user_permission_overrides o
           JOIN permissions p ON p.permission_id = o.permission_id
          WHERE o.tenant_id = $1 AND o.user_id = $2 ORDER BY p.code`,
        [current.tenantId, row.userId],
      )
      const doctor = await one<DoctorRow>(
        client,
        `SELECT doctor_id AS "doctorId", display_name AS "displayName", status,
                license_number AS "licenseNumber", created_at AS "createdAt", updated_at AS "updatedAt"
           FROM doctors WHERE tenant_id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [current.tenantId, row.userId],
      )
      return {
        row,
        overrides,
        doctor,
      }
    })
    const [enriched] = await enrichStaff(pools.platform, [detail.row])
    return {
      ...staffDto(enriched ?? detail.row),
      permissionOverrides: detail.overrides.map((item) => ({ permissionCode: item.code, effect: item.effect })),
      doctorProfile: detail.doctor
        ? {
            id: detail.doctor.doctorId,
            displayName: detail.doctor.displayName,
            status: detail.doctor.status,
            licenseNumber: detail.doctor.licenseNumber,
          }
        : null,
    }
  }

  async function inviteStaff(request: FastifyRequest, input: CreateInvitationInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    assertRoleAssignment(current.roleName, input.role)

    await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      await assertEntitlement(client, pools.platform, current.tenantId, 'staff')
      await assertBranch(client, current.tenantId, input.branchId)
      await assertDepartment(client, current.tenantId, input.departmentId, input.branchId)
    })

    const email = input.email.trim().toLowerCase()
    const identifierKey = normalizeIdentifier(email)
    const phone = input.phone ? normalizeIdentifier(input.phone) : null
    let createdUserId: string | null = null

    try {
      createdUserId = await withPlatformTransaction(pools.platform, async (client) => {
        const duplicate = await one<{ total: string }>(
          client,
          `SELECT count(*)::text AS total FROM users
            WHERE lower(primary_email::text) = $1 OR ($2::text IS NOT NULL AND primary_phone_e164 = $2)`,
          [email, phone],
        )
        if (number(duplicate?.total) > 0) {
          fail(409, 'STAFF_CONFLICT', 'توجد هوية مستخدم بهذا البريد أو الرقم بالفعل.')
        }
        const user = await one<{ userId: string }>(
          client,
          `INSERT INTO users (full_name, primary_email, primary_phone_e164, status)
           VALUES ($1, $2, $3, 'active') RETURNING user_id::text AS "userId"`,
          [input.fullName, email, phone],
        )
        await client.query(
          `INSERT INTO identities (user_id, provider, provider_key, password_hash)
           VALUES ($1, 'password', $2, NULL)`,
          [user!.userId, hmacHex(config.SESSION_PEPPER, `identity:${identifierKey}`)],
        )
        return user!.userId
      })

      try {
        return await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
          const role = await one<{ roleId: string }>(
            client,
            `SELECT role_id AS "roleId" FROM roles WHERE scope = 'tenant' AND name = $1`,
            [input.role],
          )
          if (!role) fail(400, 'INVALID_ROLE', 'الدور المحدد غير صالح.')
          await assertBranch(client, current.tenantId, input.branchId)
          await assertDepartment(client, current.tenantId, input.departmentId, input.branchId)
          const token = randomToken(32)
          const expiresAt = new Date(Date.now() + 24 * 3_600_000)
          await client.query(
            `SELECT app.tenant_create_staff_activation($1, $2, $3, $4, $5)`,
            [current.tenantId, createdUserId, tokenHash(token, config.SESSION_PEPPER), expiresAt, current.userId],
          )
          const membership = await one<{ membershipId: string }>(
            client,
            `INSERT INTO tenant_memberships (
               tenant_id, user_id, role_id, branch_id, department_id, job_title, status, invited_by, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, 'invited', $7, now(), now())
             RETURNING membership_id AS "membershipId"`,
            [
              current.tenantId,
              createdUserId,
              role.roleId,
              input.branchId ?? null,
              input.departmentId ?? null,
              input.jobTitle ?? null,
              current.userId,
            ],
          )
          await insertAudit(client, {
            tenantId: current.tenantId,
            actorId: current.userId,
            action: 'staff_invited',
            entityType: 'membership',
            entityId: membership?.membershipId ?? null,
            reason: input.reason,
            afterJson: {
              userId: createdUserId,
              role: input.role,
              branchId: input.branchId ?? null,
              departmentId: input.departmentId ?? null,
              status: 'invited',
            },
            requestId: meta.requestId,
            ipHash: meta.ipHash,
          })
          return {
            status: 'ok',
            userId: createdUserId,
            membershipId: membership?.membershipId ?? null,
            tenantId: current.tenantId,
            role: input.role,
            activationToken: token,
            expiresAt: expiresAt.toISOString(),
          }
        })
      } catch (error) {
        await withPlatformTransaction(pools.platform, async (client) => {
          await client.query('DELETE FROM identities WHERE user_id = $1', [createdUserId])
          await client.query('DELETE FROM users WHERE user_id = $1', [createdUserId])
        }).catch(() => undefined)
        throw error
      }
    } catch (error) {
      return mapWriteError(error, 'STAFF_CONFLICT', 'تعذر دعوة الموظف؛ تحقق من الهوية والصلاحيات.')
    }
  }

  async function activateStaff(request: FastifyRequest, reply: FastifyReply, input: ActivateStaffInput) {
    const tokenDigest = tokenHash(input.token, config.SESSION_PEPPER)
    sensitiveLimit(request, reply, `staff-activation:${tokenDigest}`, 10)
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
        const activation = await one<{ activationId: string; tenantId: string; userId: string }>(
          client,
          `SELECT activation_id AS "activationId", tenant_id AS "tenantId", user_id AS "userId"
             FROM app.tenant_consume_staff_activation($1)`,
          [tokenDigest],
        )
        if (!activation) fail(401, 'ACTIVATION_INVALID', 'رمز التفعيل غير صالح أو منتهي.')
        const identity = await one<{ identityId: string; passwordHash: string | null }>(
          client,
          `SELECT identity_id AS "identityId", password_hash AS "passwordHash"
             FROM identities WHERE user_id = $1 AND provider = 'password'`,
          [activation.userId],
        )
        if (!identity || identity.passwordHash) fail(401, 'ACTIVATION_INVALID', 'رمز التفعيل غير صالح أو منتهي.')
        const passwordHash = await hashPassword(password.data, config)
        await client.query(
          `UPDATE identities SET password_hash = $2, password_changed_at = now() WHERE identity_id = $1`,
          [identity.identityId, passwordHash],
        )
        await client.query('SELECT app.tenant_activate_staff_membership($1, $2)', [
          activation.tenantId,
          activation.userId,
        ])
        await client.query('SELECT app.tenant_revoke_user_sessions($1, $2)', [
          activation.tenantId,
          activation.userId,
        ])
        return { status: 'ok', userId: activation.userId, tenantId: activation.tenantId }
      })
    } catch (error) {
      if (isRaiseException(error)) {
        fail(401, 'ACTIVATION_INVALID', 'رمز التفعيل غير صالح أو منتهي.')
      }
      return mapWriteError(error, 'ACTIVATION_INVALID', 'رمز التفعيل غير صالح أو منتهي.')
    }
  }

  async function mutateStaff(request: FastifyRequest, id: string, input: StaffMutationInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await one<StaffRow>(
        client,
        `SELECT m.membership_id AS "membershipId", m.user_id AS "userId", m.role_id AS "roleId",
                m.branch_id AS "branchId", m.department_id AS "departmentId", m.job_title AS "jobTitle",
                m.status, m.revoked_at AS "revokedAt", r.name AS "roleName"
           FROM tenant_memberships m
           JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant'
          WHERE m.tenant_id = $1 AND m.membership_id = $2`,
        [current.tenantId, id],
      )
      if (!before) fail(404, 'STAFF_NOT_FOUND', 'الموظف غير موجود في هذه العيادة.')
      if (before.userId === current.userId) {
        fail(409, 'SELF_MEMBERSHIP_PROTECTED', 'لا يمكن تعديل عضويتك الخاصة من هنا.')
      }
      const targetRole = input.role ?? before.roleName
      assertRoleAssignment(current.roleName, targetRole)
      if (targetRole === 'tenant_owner' && current.roleName !== 'tenant_owner') {
        fail(403, 'PRIVILEGE_ESCALATION', 'فقط مالك العيادة يمكنه تعيين مالك آخر.')
      }
      let roleId = before.roleId
      if (input.role && input.role !== before.roleName) {
        const role = await one<{ roleId: string }>(
          client,
          `SELECT role_id AS "roleId" FROM roles WHERE scope = 'tenant' AND name = $1`,
          [input.role],
        )
        if (!role) fail(400, 'INVALID_ROLE', 'الدور المحدد غير صالح.')
        roleId = role.roleId
      }
      const branchId = input.branchId !== undefined ? input.branchId : before.branchId
      const departmentId = input.departmentId !== undefined ? input.departmentId : before.departmentId
      await assertBranch(client, current.tenantId, branchId)
      await assertDepartment(client, current.tenantId, departmentId, branchId)
      if (input.status && input.status !== before.status) {
        if (before.status === 'invited') {
          fail(409, 'INVALID_MEMBERSHIP_TRANSITION', 'يجب على الموظف إكمال التفعيل أولاً.')
        }
      }
      const nextStatus = input.status ?? before.status
      const row = await one<StaffRow>(
        client,
        `UPDATE tenant_memberships
            SET role_id = $3, branch_id = $4, department_id = $5, job_title = $6, status = $7::varchar,
                accepted_at = CASE WHEN $7::varchar = 'active' THEN coalesce(accepted_at, now()) ELSE accepted_at END,
                revoked_at = CASE WHEN $7::varchar = 'suspended' THEN coalesce(revoked_at, now()) ELSE NULL END,
                updated_at = now()
          WHERE tenant_id = $1 AND membership_id = $2
          RETURNING membership_id AS "membershipId", user_id AS "userId", status`,
        [
          current.tenantId,
          id,
          roleId,
          branchId ?? null,
          departmentId ?? null,
          input.jobTitle !== undefined ? input.jobTitle : before.jobTitle,
          nextStatus,
        ],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'staff_membership_updated',
        entityType: 'membership',
        entityId: id,
        reason: input.reason,
        beforeJson: {
          role: before.roleName,
          branchId: before.branchId,
          departmentId: before.departmentId,
          jobTitle: before.jobTitle,
          status: before.status,
        },
        afterJson: {
          role: targetRole,
          branchId: branchId ?? null,
          departmentId: departmentId ?? null,
          jobTitle: input.jobTitle !== undefined ? input.jobTitle : before.jobTitle,
          status: row!.status,
        },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
    })
    return getStaff(id, request)
  }

  async function updateStaff(request: FastifyRequest, id: string, input: UpdateStaffInput) {
    return mutateStaff(request, id, input)
  }

  async function changeStaffStatus(request: FastifyRequest, id: string, input: ChangeStaffStatusInput) {
    return mutateStaff(request, id, { status: input.status, reason: input.reason })
  }

  async function revokeStaff(request: FastifyRequest, id: string, input: RevokeStaffInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const revoked = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const before = await one<{ userId: string; status: string; revokedAt: Date | null }>(
        client,
        `SELECT m.user_id AS "userId", m.status, m.revoked_at AS "revokedAt"
           FROM tenant_memberships m WHERE m.tenant_id = $1 AND m.membership_id = $2`,
        [current.tenantId, id],
      )
      if (!before) fail(404, 'STAFF_NOT_FOUND', 'الموظف غير موجود في هذه العيادة.')
      if (before.userId === current.userId) {
        fail(409, 'SELF_MEMBERSHIP_PROTECTED', 'لا يمكن إلغاء وصولك الخاص من هنا.')
      }
      if (before.revokedAt) fail(409, 'ALREADY_REVOKED', 'تم إلغاء وصول هذا الموظف بالفعل.')
      await client.query(
        `UPDATE tenant_memberships
            SET status = 'suspended', revoked_at = now(), updated_at = now()
          WHERE tenant_id = $1 AND membership_id = $2`,
        [current.tenantId, id],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'staff_access_revoked',
        entityType: 'membership',
        entityId: id,
        reason: input.reason,
        beforeJson: { status: before.status },
        afterJson: { status: 'suspended', revokedAt: true },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
      return before.userId
    })
    await pools.platform.query('SELECT app.tenant_revoke_user_sessions($1, $2)', [current.tenantId, revoked])
    return { status: 'ok', membershipId: id }
  }

  async function listRoles() {
    const rows = await many<{ roleId: string; name: string; description: string | null; isSystem: boolean }>(
      pools.platform,
      `SELECT role_id AS "roleId", name, description, is_system AS "isSystem"
         FROM roles WHERE scope = 'tenant' ORDER BY name`,
    )
    const permissions = await many<{ roleId: string; code: string }>(
      pools.platform,
      `SELECT rp.role_id AS "roleId", p.code
         FROM role_permissions rp JOIN permissions p ON p.permission_id = rp.permission_id
        WHERE p.scope = 'tenant' ORDER BY p.code`,
    )
    return rows.map((row) => ({
      id: row.roleId,
      name: row.name,
      description: row.description,
      isSystem: row.isSystem,
      permissions: permissions.filter((item) => item.roleId === row.roleId).map((item) => item.code),
    }))
  }

  async function listPermissions() {
    const rows = await many<{ code: string; description: string | null }>(
      pools.platform,
      `SELECT code, description FROM permissions WHERE scope = 'tenant' ORDER BY code`,
    )
    return rows
  }

  async function addPermissionOverride(request: FastifyRequest, membershipId: string, input: PermissionOverrideInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    if (input.effect === 'grant' && !current.permissions.includes(input.permissionCode)) {
      fail(403, 'PERMISSION_NOT_HELD', 'لا يمكنك منح صلاحية لا تمتلكها.')
    }
    const permission = await one<{ permissionId: string }>(
      pools.platform,
      `SELECT permission_id AS "permissionId" FROM permissions WHERE code = $1 AND scope = 'tenant'`,
      [input.permissionCode],
    )
    if (!permission) fail(400, 'INVALID_PERMISSION', 'رمز الصلاحية غير صالح لهذه العيادة.')
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const staff = await one<{ userId: string }>(
        client,
        `SELECT user_id AS "userId" FROM tenant_memberships
          WHERE tenant_id = $1 AND membership_id = $2 AND status = 'active'`,
        [current.tenantId, membershipId],
      )
      if (!staff) fail(404, 'STAFF_NOT_FOUND', 'الموظف غير موجود أو غير نشط في هذه العيادة.')
      if (staff.userId === current.userId) {
        fail(409, 'SELF_OVERRIDE_PROTECTED', 'لا يمكن تعديل صلاحياتك الخاصة من هنا.')
      }
      const before = await one<{ effect: string }>(
        client,
        `SELECT effect FROM user_permission_overrides
          WHERE tenant_id = $1 AND user_id = $2 AND permission_id = $3`,
        [current.tenantId, staff.userId, permission.permissionId],
      )
      await client.query(
        `INSERT INTO user_permission_overrides (tenant_id, user_id, permission_id, effect, created_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (tenant_id, user_id, permission_id)
         DO UPDATE SET effect = EXCLUDED.effect, updated_at = now(), created_by = EXCLUDED.created_by`,
        [current.tenantId, staff.userId, permission.permissionId, input.effect, current.userId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'permission_override_changed',
        entityType: 'membership',
        entityId: membershipId,
        reason: input.reason,
        beforeJson: before ? { permissionCode: input.permissionCode, effect: before.effect } : null,
        afterJson: { permissionCode: input.permissionCode, effect: input.effect },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
      return { membershipId, permissionCode: input.permissionCode, effect: input.effect }
    })
  }

  async function removePermissionOverride(
    request: FastifyRequest,
    membershipId: string,
    permissionCode: string,
    input: RemovePermissionOverrideInput,
  ) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    const permission = await one<{ permissionId: string }>(
      pools.platform,
      `SELECT permission_id AS "permissionId" FROM permissions WHERE code = $1 AND scope = 'tenant'`,
      [permissionCode],
    )
    if (!permission) fail(400, 'INVALID_PERMISSION', 'رمز الصلاحية غير صالح لهذه العيادة.')
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const staff = await one<{ userId: string }>(
        client,
        `SELECT user_id AS "userId" FROM tenant_memberships
          WHERE tenant_id = $1 AND membership_id = $2 AND status = 'active'`,
        [current.tenantId, membershipId],
      )
      if (!staff) fail(404, 'STAFF_NOT_FOUND', 'الموظف غير موجود أو غير نشط في هذه العيادة.')
      if (staff.userId === current.userId) {
        fail(409, 'SELF_OVERRIDE_PROTECTED', 'لا يمكن تعديل صلاحياتك الخاصة من هنا.')
      }
      const before = await one<{ effect: string }>(
        client,
        `SELECT effect FROM user_permission_overrides
          WHERE tenant_id = $1 AND user_id = $2 AND permission_id = $3`,
        [current.tenantId, staff.userId, permission.permissionId],
      )
      await client.query(
        `DELETE FROM user_permission_overrides
          WHERE tenant_id = $1 AND user_id = $2 AND permission_id = $3`,
        [current.tenantId, staff.userId, permission.permissionId],
      )
      await insertAudit(client, {
        tenantId: current.tenantId,
        actorId: current.userId,
        action: 'permission_override_removed',
        entityType: 'membership',
        entityId: membershipId,
        reason: input.reason,
        beforeJson: before ? { permissionCode, effect: before.effect } : null,
        afterJson: { permissionCode, effect: null },
        requestId: meta.requestId,
        ipHash: meta.ipHash,
      })
      return { membershipId, permissionCode, effect: null }
    })
  }

  async function listDoctors(query: TenantListQuery, request: FastifyRequest) {
    const current = actor(request)
    return withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['d.tenant_id = $1', 'd.deleted_at IS NULL']
      const params: unknown[] = [current.tenantId]
      if (query.search) {
        params.push(`%${query.search}%`)
        clauses.push(`(d.display_name ILIKE $${params.length} OR d.license_number ILIKE $${params.length})`)
      }
      if (query.status) {
        params.push(query.status)
        clauses.push(`d.status = $${params.length}`)
      }
      if (query.branchId) {
        params.push(query.branchId)
        clauses.push(`d.branch_id = $${params.length}`)
      }
      if (query.departmentId) {
        params.push(query.departmentId)
        clauses.push(`d.department_id = $${params.length}`)
      }
      const sort = query.sort === 'created' ? 'd.created_at DESC' : 'd.display_name ASC'
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      const rows = await many<DoctorRow>(
        client,
        `SELECT d.doctor_id AS "doctorId", d.user_id AS "userId",
                d.branch_id AS "branchId", b.name AS "branchName", d.department_id AS "departmentId",
                dep.name AS "departmentName", d.license_number AS "licenseNumber", d.display_name AS "displayName",
                d.bio, d.status, d.created_at AS "createdAt", d.updated_at AS "updatedAt",
                count(*) OVER () AS total
           FROM doctors d
           LEFT JOIN branches b ON b.branch_id = d.branch_id
           LEFT JOIN departments dep ON dep.department_id = d.department_id
          WHERE ${clauses.join(' AND ')} ORDER BY ${sort}
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
      const enriched = await enrichDoctors(pools.platform, rows)
      return {
        items: enriched.map(doctorDto),
        page: query.page,
        pageSize: query.pageSize,
        total: rows.length ? number(rows[0]!.total) : 0,
      }
    })
  }

  async function getDoctor(id: string, request: FastifyRequest) {
    const current = actor(request)
    const row = await withTenantTransaction(pools.tenant, current.tenantId, (client) =>
      one<DoctorRow>(
        client,
        `SELECT d.doctor_id AS "doctorId", d.user_id AS "userId",
                d.branch_id AS "branchId", b.name AS "branchName", d.department_id AS "departmentId",
                dep.name AS "departmentName", d.license_number AS "licenseNumber", d.display_name AS "displayName",
                d.bio, d.status, d.created_at AS "createdAt", d.updated_at AS "updatedAt"
           FROM doctors d
           LEFT JOIN branches b ON b.branch_id = d.branch_id
           LEFT JOIN departments dep ON dep.department_id = d.department_id
          WHERE d.tenant_id = $1 AND d.doctor_id = $2 AND d.deleted_at IS NULL`,
        [current.tenantId, id],
      ),
    )
    if (!row) fail(404, 'DOCTOR_NOT_FOUND', 'الطبيب غير موجود.')
    const [enriched] = await enrichDoctors(pools.platform, [row])
    return doctorDto(enriched ?? row)
  }

  async function assertDoctorUser(client: PoolClient, tenantId: string, userId: string | null | undefined) {
    if (!userId) return
    const membership = await one<{ membershipId: string }>(
      client,
      `SELECT membership_id AS "membershipId" FROM tenant_memberships
        WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'`,
      [tenantId, userId],
    )
    if (!membership) fail(400, 'INVALID_DOCTOR_USER', 'المستخدم المحدد ليس عضواً نشطاً في هذه العيادة.')
  }

  async function createDoctor(request: FastifyRequest, input: CreateDoctorInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    try {
      return await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
        await assertEntitlement(client, pools.platform, current.tenantId, 'doctors')
        await assertBranch(client, current.tenantId, input.branchId)
        await assertDepartment(client, current.tenantId, input.departmentId, input.branchId)
        await assertDoctorUser(client, current.tenantId, input.userId)
        const row = await one<DoctorRow>(
          client,
          `INSERT INTO doctors (
             tenant_id, user_id, branch_id, department_id, license_number, display_name, bio, status, created_by, updated_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
           RETURNING doctor_id AS "doctorId", user_id AS "userId", branch_id AS "branchId",
                     department_id AS "departmentId", license_number AS "licenseNumber",
                     display_name AS "displayName", bio, status, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [
            current.tenantId,
            input.userId ?? null,
            input.branchId ?? null,
            input.departmentId ?? null,
            input.licenseNumber ?? null,
            input.displayName,
            input.bio ?? null,
            input.status,
            current.userId,
          ],
        )
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'doctor_created',
          entityType: 'doctor',
          entityId: row!.doctorId,
          reason: input.reason,
          afterJson: doctorDto(row!),
          requestId: meta.requestId,
          ipHash: meta.ipHash,
        })
        return doctorDto(row!)
      })
    } catch (error) {
      return mapWriteError(error, 'DOCTOR_CONFLICT', 'يوجد طبيب بنفس الرخصة أو المستخدم في هذه العيادة.')
    }
  }

  async function updateDoctor(request: FastifyRequest, id: string, input: UpdateDoctorInput) {
    const current = actor(request)
    const meta = requestMeta(request, config)
    try {
      return await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
        const before = await one<DoctorRow>(
          client,
          `SELECT doctor_id AS "doctorId", user_id AS "userId", branch_id AS "branchId",
                  department_id AS "departmentId", license_number AS "licenseNumber",
                  display_name AS "displayName", bio, status, created_at AS "createdAt", updated_at AS "updatedAt"
             FROM doctors WHERE tenant_id = $1 AND doctor_id = $2 AND deleted_at IS NULL`,
          [current.tenantId, id],
        )
        if (!before) fail(404, 'DOCTOR_NOT_FOUND', 'الطبيب غير موجود.')
        const branchId = input.branchId !== undefined ? input.branchId : before.branchId
        const departmentId = input.departmentId !== undefined ? input.departmentId : before.departmentId
        const userId = input.userId !== undefined ? input.userId : before.userId
        await assertBranch(client, current.tenantId, branchId)
        await assertDepartment(client, current.tenantId, departmentId, branchId)
        await assertDoctorUser(client, current.tenantId, userId)
        const row = await one<DoctorRow>(
          client,
          `UPDATE doctors
              SET user_id = $3, branch_id = $4, department_id = $5, license_number = $6,
                  display_name = $7, bio = $8, status = $9, updated_by = $10, updated_at = now()
            WHERE tenant_id = $1 AND doctor_id = $2 AND deleted_at IS NULL
            RETURNING doctor_id AS "doctorId", user_id AS "userId", branch_id AS "branchId",
                      department_id AS "departmentId", license_number AS "licenseNumber",
                      display_name AS "displayName", bio, status, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [
            current.tenantId,
            id,
            userId ?? null,
            branchId ?? null,
            departmentId ?? null,
            input.licenseNumber !== undefined ? input.licenseNumber : before.licenseNumber,
            input.displayName ?? before.displayName,
            input.bio !== undefined ? input.bio : before.bio,
            input.status ?? before.status,
            current.userId,
          ],
        )
        await insertAudit(client, {
          tenantId: current.tenantId,
          actorId: current.userId,
          action: 'doctor_updated',
          entityType: 'doctor',
          entityId: id,
          reason: input.reason,
          beforeJson: doctorDto(before),
          afterJson: doctorDto(row!),
          requestId: meta.requestId,
          ipHash: meta.ipHash,
        })
        return doctorDto(row!)
      })
    } catch (error) {
      return mapWriteError(error, 'DOCTOR_CONFLICT', 'يوجد طبيب بنفس الرخصة أو المستخدم في هذه العيادة.')
    }
  }

  async function listAudit(query: TenantListQuery, request: FastifyRequest) {
    const current = actor(request)
    const rows = await withTenantTransaction(pools.tenant, current.tenantId, async (client) => {
      const clauses = ['a.tenant_id = $1']
      const params: unknown[] = [current.tenantId]
      if (query.search) {
        params.push(`%${query.search}%`)
        clauses.push(`(a.action ILIKE $${params.length} OR a.entity_type ILIKE $${params.length})`)
      }
      const { limit, offset } = pagination(query)
      params.push(limit, offset)
      return many<AuditRow>(
        client,
        `SELECT a.audit_id AS "auditId", a.action, a.entity_type AS "entityType", a.entity_id AS "entityId",
                a.reason, a.user_id::text AS "actorId", a.created_at AS "createdAt", count(*) OVER () AS total
           FROM audit_logs a
          WHERE ${clauses.join(' AND ')} ORDER BY a.created_at DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
    })
    const users = await userMap(
      pools.platform,
      rows.map((row) => row.actorId).filter((value): value is string => Boolean(value)),
    )
    return {
      items: rows.map((row) => ({
        id: row.auditId,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        reason: row.reason,
        actorName: row.actorId ? (users.get(row.actorId)?.fullName ?? null) : null,
        createdAt: iso(row.createdAt),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total: rows.length ? number(rows[0]!.total) : 0,
    }
  }

  return {
    getSettings,
    updateSettings,
    listBranches,
    getBranch,
    createBranch,
    updateBranch,
    changeBranchStatus,
    assignDepartmentToBranch,
    assignStaffToBranch,
    listDepartments,
    getDepartment,
    createDepartment,
    updateDepartment,
    changeDepartmentStatus,
    listStaff,
    getStaff,
    inviteStaff,
    activateStaff,
    updateStaff,
    changeStaffStatus,
    revokeStaff,
    listRoles,
    listPermissions,
    addPermissionOverride,
    removePermissionOverride,
    listDoctors,
    getDoctor,
    createDoctor,
    updateDoctor,
    listAudit,
  }
}

export type ClinicService = ReturnType<typeof createClinicService>
