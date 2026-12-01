import type { Pool, PoolClient } from 'pg'
import { AppError } from '../lib/errors.js'

export type SessionScope = 'platform' | 'tenant_staff' | 'patient_portal'
export type SessionStatus = 'pending_mfa' | 'active' | 'revoked' | 'expired'

export type SessionRow = {
  sessionId: string
  userId: string
  tokenHash: string
  csrfHash: string | null
  challengeHash: string | null
  scope: SessionScope
  status: SessionStatus
  activeTenantId: string | null
  mfaVerifiedAt: Date | null
  lastSeenAt: Date
  expiresAt: Date
  absoluteExpiresAt: Date
  revokedAt: Date | null
  ipHash: string | null
  userAgentHash: string | null
  createdAt: Date
}

export type LoginIdentity = {
  identityId: string
  userId: string
  passwordHash: string | null
  failedAttempts: number
  lockedUntil: Date | null
  userStatus: string
  fullName: string
  mfaEnabledAt: Date | null
  platformAdminId: string | null
  platformAdminStatus: string | null
  platformMfaRequired: boolean | null
}

export type Membership = {
  membershipId: string
  tenantId: string
  roleId: string
  branchId: string | null
  roleName: string
  membershipStatus: string
  tenantStatus: string
}

export type PortalAccess = {
  accessId: string
  tenantId: string
  patientId: string
  relationshipCode: string
  status: string
}

const sessionColumns = `
  session_id AS "sessionId", user_id AS "userId", token_hash AS "tokenHash",
  csrf_hash AS "csrfHash", challenge_hash AS "challengeHash", scope, status,
  active_tenant_id AS "activeTenantId", mfa_verified_at AS "mfaVerifiedAt",
  last_seen_at AS "lastSeenAt", expires_at AS "expiresAt",
  absolute_expires_at AS "absoluteExpiresAt", revoked_at AS "revokedAt",
  ip_hash AS "ipHash", user_agent_hash AS "userAgentHash", created_at AS "createdAt"
`

export async function findPasswordIdentity(pool: Pool, providerKeyHash: string): Promise<LoginIdentity | null> {
  const result = await pool.query<{
    identityId: string
    userId: string
    passwordHash: string | null
    failedAttempts: number
    lockedUntil: Date | null
    userStatus: string
    fullName: string
    mfaEnabledAt: Date | null
    platformAdminId: string | null
    platformAdminStatus: string | null
    platformMfaRequired: boolean | null
  }>(
    `SELECT i.identity_id::text AS "identityId", i.user_id::text AS "userId",
            i.password_hash AS "passwordHash", i.failed_attempts AS "failedAttempts",
            i.locked_until AS "lockedUntil", u.status AS "userStatus", u.full_name AS "fullName",
            u.mfa_enabled_at AS "mfaEnabledAt", pa.platform_admin_id::text AS "platformAdminId",
            pa.status AS "platformAdminStatus", pa.mfa_required AS "platformMfaRequired"
     FROM identities i
     JOIN users u ON u.user_id = i.user_id
     LEFT JOIN platform_admins pa ON pa.user_id = u.user_id AND pa.status = 'active'
     WHERE i.provider = 'password' AND i.provider_key = $1`,
    [providerKeyHash],
  )
  return result.rows[0] ?? null
}

export async function recordLoginFailure(
  pool: Pool,
  identityId: string,
  failedAttempts: number,
  lockedUntil: Date | null,
): Promise<void> {
  await pool.query(
    'UPDATE identities SET failed_attempts = $2, locked_until = $3 WHERE identity_id = $1',
    [identityId, failedAttempts, lockedUntil],
  )
}

export async function resetLoginFailures(pool: Pool, identityId: string): Promise<void> {
  await pool.query(
    'UPDATE identities SET failed_attempts = 0, locked_until = NULL WHERE identity_id = $1',
    [identityId],
  )
}

export async function getUser(pool: Pool, userId: string): Promise<{ userId: string; fullName: string; status: string; mfaEnabledAt: Date | null } | null> {
  const result = await pool.query<{
    userId: string
    fullName: string
    status: string
    mfaEnabledAt: Date | null
  }>(
    'SELECT user_id::text AS "userId", full_name AS "fullName", status, mfa_enabled_at AS "mfaEnabledAt" FROM users WHERE user_id = $1',
    [userId],
  )
  return result.rows[0] ?? null
}

export async function getPlatformAdmin(
  pool: Pool,
  userId: string,
): Promise<{ platformAdminId: string; status: string; mfaRequired: boolean; roleName: string } | null> {
  const result = await pool.query<{
    platformAdminId: string
    status: string
    mfaRequired: boolean
    roleName: string
  }>(
    `SELECT platform_admin_id::text AS "platformAdminId", status, mfa_required AS "mfaRequired",
            role_name AS "roleName"
     FROM platform_admins WHERE user_id = $1 AND status = 'active'`,
    [userId],
  )
  return result.rows[0] ?? null
}

export async function getMemberships(pool: Pool, userId: string): Promise<Membership[]> {
  const result = await pool.query<{
    membershipId: string
    tenantId: string
    roleId: string
    branchId: string | null
    roleName: string
    membershipStatus: string
    tenantStatus: string
  }>(
    `SELECT membership_id::text AS "membershipId", tenant_id::text AS "tenantId",
            role_id::text AS "roleId", branch_id::text AS "branchId", role_name AS "roleName",
            membership_status AS "membershipStatus", tenant_status AS "tenantStatus"
     FROM app.user_memberships($1)`,
    [userId],
  )
  return result.rows
}

export async function getPortalAccess(pool: Pool, userId: string): Promise<PortalAccess[]> {
  const result = await pool.query<{
    accessId: string
    tenantId: string
    patientId: string
    relationshipCode: string
    status: string
  }>(
    `SELECT access_id::text AS "accessId", tenant_id::text AS "tenantId",
            patient_id::text AS "patientId", relationship_code AS "relationshipCode", status
     FROM app.portal_access($1)`,
    [userId],
  )
  return result.rows
}

export async function getRolePermissionCodes(pool: Pool, roleId: string): Promise<string[]> {
  const result = await pool.query<{ code: string }>(
    `SELECT p.code FROM role_permissions rp
     JOIN permissions p ON p.permission_id = rp.permission_id
     WHERE rp.role_id = $1`,
    [roleId],
  )
  return result.rows.map((row) => row.code)
}

export async function getPermissionOverrides(
  client: PoolClient,
  tenantId: string,
  userId: string,
): Promise<Array<{ code: string; effect: 'grant' | 'deny' }>> {
  const result = await client.query<{ code: string; effect: 'grant' | 'deny' }>(
    `SELECT p.code, o.effect FROM user_permission_overrides o
     JOIN permissions p ON p.permission_id = o.permission_id
     WHERE o.tenant_id = $1 AND o.user_id = $2`,
    [tenantId, userId],
  )
  return result.rows
}

export async function createSession(
  pool: Pool,
  input: {
    userId: string
    tokenHash: string
    csrfHash: string
    challengeHash?: string | null
    scope: SessionScope
    status?: SessionStatus
    activeTenantId?: string | null
    mfaVerifiedAt?: Date | null
    ipHash?: string | null
    userAgentHash?: string | null
    idleMs: number
    absoluteMs: number
  },
): Promise<SessionRow> {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + input.idleMs)
  const absoluteExpiresAt = new Date(now.getTime() + input.absoluteMs)
  const result = await pool.query<SessionRow>(
    `INSERT INTO sessions (user_id, token_hash, csrf_hash, challenge_hash, scope, status,
                           active_tenant_id, mfa_verified_at, ip_hash, user_agent_hash,
                           expires_at, absolute_expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING ${sessionColumns}`,
    [
      input.userId,
      input.tokenHash,
      input.csrfHash,
      input.challengeHash ?? null,
      input.scope,
      input.status ?? 'active',
      input.activeTenantId ?? null,
      input.mfaVerifiedAt ?? null,
      input.ipHash ?? null,
      input.userAgentHash ?? null,
      expiresAt,
      absoluteExpiresAt,
    ],
  )
  return result.rows[0]!
}

export async function getSessionByTokenHash(pool: Pool, tokenHash: string): Promise<SessionRow | null> {
  const result = await pool.query<SessionRow>(
    `SELECT ${sessionColumns} FROM sessions WHERE token_hash = $1`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}

export async function getSessionByChallengeHash(pool: Pool, challengeHash: string): Promise<SessionRow | null> {
  const result = await pool.query<SessionRow>(
    `SELECT ${sessionColumns} FROM sessions
      WHERE challenge_hash = $1 AND status = 'pending_mfa'
        AND expires_at > now() AND absolute_expires_at > now()`,
    [challengeHash],
  )
  return result.rows[0] ?? null
}

export async function touchSession(pool: Pool, sessionId: string, idleMs: number): Promise<void> {
  const now = new Date()
  const idleExpiresAt = new Date(now.getTime() + idleMs)
  await pool.query(
    `UPDATE sessions SET last_seen_at = $2, expires_at = LEAST(absolute_expires_at, $3)
     WHERE session_id = $1`,
    [sessionId, now, idleExpiresAt],
  )
}

export async function revokeSession(pool: Pool, sessionId: string, status: SessionStatus = 'revoked'): Promise<void> {
  await pool.query(
    'UPDATE sessions SET status = $2, revoked_at = now(), token_hash = $3 WHERE session_id = $1',
    [sessionId, status, `revoked:${sessionId}`],
  )
}

export async function revokeAllSessions(pool: Pool, userId: string): Promise<void> {
  await pool.query(
    `UPDATE sessions SET status = 'revoked', revoked_at = now(), token_hash = 'revoked:' || session_id::text
     WHERE user_id = $1 AND status <> 'revoked'`,
    [userId],
  )
}

export async function listSessions(pool: Pool, userId: string): Promise<SessionRow[]> {
  const result = await pool.query<SessionRow>(
    `SELECT ${sessionColumns} FROM sessions WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  )
  return result.rows
}

export async function setActiveTenant(pool: Pool, sessionId: string, tenantId: string | null): Promise<void> {
  await pool.query('UPDATE sessions SET active_tenant_id = $2 WHERE session_id = $1', [sessionId, tenantId])
}

export async function setMfaVerified(pool: Pool, sessionId: string, at: Date): Promise<void> {
  await pool.query('UPDATE sessions SET mfa_verified_at = $2 WHERE session_id = $1', [sessionId, at])
}

export async function upsertMfaTotp(pool: Pool, userId: string, secretEncrypted: string): Promise<void> {
  await pool.query(
    `INSERT INTO mfa_totp (user_id, secret_encrypted) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET secret_encrypted = EXCLUDED.secret_encrypted,
       enabled_at = NULL, last_used_step = NULL`,
    [userId, secretEncrypted],
  )
}

export async function getMfaTotp(
  pool: Pool,
  userId: string,
): Promise<{ secretEncrypted: string; enabledAt: Date | null; lastUsedStep: number | null } | null> {
  const result = await pool.query<{
    secretEncrypted: string
    enabledAt: Date | null
    lastUsedStep: number | null
  }>(
    `SELECT secret_encrypted AS "secretEncrypted", enabled_at AS "enabledAt",
            last_used_step AS "lastUsedStep" FROM mfa_totp WHERE user_id = $1`,
    [userId],
  )
  return result.rows[0] ?? null
}

export async function enableMfa(pool: Pool, userId: string, step: number): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('UPDATE mfa_totp SET enabled_at = now(), last_used_step = $2 WHERE user_id = $1', [userId, step])
    await client.query('UPDATE users SET mfa_enabled_at = now() WHERE user_id = $1', [userId])
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function consumeTotpStep(pool: Pool, userId: string, step: number): Promise<boolean> {
  const result = await pool.query<{ updated: number }>(
    `UPDATE mfa_totp SET last_used_step = $2
     WHERE user_id = $1 AND enabled_at IS NOT NULL
       AND (last_used_step IS NULL OR last_used_step < $2)
     RETURNING 1 AS updated`,
    [userId, step],
  )
  return (result.rowCount ?? 0) > 0
}

export async function replaceRecoveryCodes(
  pool: Pool,
  userId: string,
  hashes: string[],
): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('UPDATE mfa_recovery_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId])
    for (const hash of hashes) {
      await client.query('INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)', [userId, hash])
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function consumeRecoveryCode(pool: Pool, codeHash: string): Promise<string | null> {
  const result = await pool.query<{ userId: string }>(
    `UPDATE mfa_recovery_codes SET used_at = now()
     WHERE code_hash = $1 AND used_at IS NULL
     RETURNING user_id::text AS "userId"`,
    [codeHash],
  )
  return result.rows[0]?.userId ?? null
}

export async function createPortalOtp(
  pool: Pool,
  providerKeyHash: string,
  codeHash: string,
  expiresAt: Date,
): Promise<void> {
  await pool.query(
    `INSERT INTO portal_otp_codes (provider_key_hash, code_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [providerKeyHash, codeHash, expiresAt],
  )
}

export async function findLatestPortalOtp(
  pool: Pool,
  providerKeyHash: string,
): Promise<{ otpId: string; codeHash: string; attempts: number; expiresAt: Date; consumedAt: Date | null } | null> {
  const result = await pool.query<{
    otpId: string
    codeHash: string
    attempts: number
    expiresAt: Date
    consumedAt: Date | null
  }>(
    `SELECT otp_id::text AS "otpId", code_hash AS "codeHash", attempts, expires_at AS "expiresAt",
            consumed_at AS "consumedAt"
     FROM portal_otp_codes WHERE provider_key_hash = $1
     ORDER BY created_at DESC LIMIT 1`,
    [providerKeyHash],
  )
  return result.rows[0] ?? null
}

export async function incrementPortalOtpAttempts(pool: Pool, otpId: string): Promise<number> {
  const result = await pool.query<{ attempts: number }>(
    'UPDATE portal_otp_codes SET attempts = attempts + 1 WHERE otp_id = $1 RETURNING attempts',
    [otpId],
  )
  return result.rows[0]?.attempts ?? 0
}

export async function consumePortalOtp(pool: Pool, otpId: string): Promise<void> {
  await pool.query('UPDATE portal_otp_codes SET consumed_at = now() WHERE otp_id = $1', [otpId])
}

export async function findOtpIdentity(
  pool: Pool,
  providerKeyHash: string,
): Promise<{ userId: string; userStatus: string } | null> {
  const result = await pool.query<{ userId: string; userStatus: string }>(
    `SELECT i.user_id::text AS "userId", u.status AS "userStatus"
     FROM identities i JOIN users u ON u.user_id = i.user_id
     WHERE i.provider = 'otp' AND i.provider_key = $1`,
    [providerKeyHash],
  )
  return result.rows[0] ?? null
}

export async function insertPlatformAudit(
  pool: Pool | PoolClient,
  input: {
    adminId?: string | null
    action: string
    targetType: string
    targetId?: string | null
    reason: string
    ipHash?: string | null
    beforeJson?: unknown
    afterJson?: unknown
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO platform_audit_logs
       (admin_id, action, target_type, target_id, reason, ip_hash, before_json, after_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
    [
      input.adminId ?? null,
      input.action,
      input.targetType,
      input.targetId ?? null,
      input.reason,
      input.ipHash ?? null,
      input.beforeJson === undefined ? null : JSON.stringify(input.beforeJson),
      input.afterJson === undefined ? null : JSON.stringify(input.afterJson),
    ],
  )
}

export function forbidden(message = 'لا تملك صلاحية الوصول إلى هذه العيادة.'): AppError {
  return new AppError({ status: 403, code: 'TENANT_FORBIDDEN', message })
}
