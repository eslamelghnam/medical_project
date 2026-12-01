import type { Env } from '../config/env.js'
import type { Pools } from '../db/client.js'
import type { Membership, SessionRow } from './store.js'

export const CSRF_COOKIE_NAME = 'eyadaty_csrf'

export type AuthContext = {
  config: Env
  pools: Pools
  secureCookies: boolean
  sessionCookieName: string
}

export type TenantAuthorization = {
  membership: Membership
  permissions: string[]
}

export type AuthenticatedUser = {
  userId: string
  fullName: string
  status: string
  mfaEnabledAt: Date | null
  session: SessionRow
  platformAdmin: { platformAdminId: string; status: string; mfaRequired: boolean; roleName: string } | null
  memberships: Membership[]
  tenant?: TenantAuthorization
}

export function createAuthContext(config: Env, pools: Pools): AuthContext {
  const secureCookies = config.COOKIE_SECURE || config.NODE_ENV === 'production'
  return {
    config,
    pools,
    secureCookies,
    sessionCookieName: secureCookies ? '__Host-eyadaty_session' : 'eyadaty_session',
  }
}
