import type { AuthContext } from './context.js'
import type { Membership } from './store.js'
import { withTenantTransaction } from '../db/client.js'
import { getPermissionOverrides, getRolePermissionCodes } from './store.js'
import { applyOverrides, OWNER_CLINICIAN_PERMISSIONS } from './permissions.js'

/**
 * Single source of truth for tenant permissions. Both request guards and
 * /auth/me use this resolver so the UI never receives rights the server would
 * not enforce. The owner-clinician codes are resolved from a platform-owned
 * tenant flag and remain subject to explicit tenant deny overrides.
 */
export async function resolveTenantPermissions(
  context: AuthContext,
  tenantId: string,
  userId: string,
  membership: Membership,
): Promise<string[]> {
  const roleCodes = await getRolePermissionCodes(context.pools.platform, membership.roleId)
  const baseCodes =
    membership.roleName === 'tenant_owner' && (await ownerClinicianEnabled(context, tenantId))
      ? [...roleCodes, ...OWNER_CLINICIAN_PERMISSIONS]
      : roleCodes
  const overrides = await withTenantTransaction(context.pools.tenant, tenantId, (client) =>
    getPermissionOverrides(client, tenantId, userId),
  )
  return applyOverrides(baseCodes, overrides)
}

async function ownerClinicianEnabled(context: AuthContext, tenantId: string): Promise<boolean> {
  const result = await context.pools.platform.query<{ enabled: boolean }>(
    'SELECT owner_clinician_enabled AS enabled FROM tenants WHERE tenant_id = $1 AND deleted_at IS NULL',
    [tenantId],
  )
  return Boolean(result.rows[0]?.enabled)
}
