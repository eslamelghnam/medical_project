import type { AppRoute } from '../appRoutes'

export type AuthScope = 'platform' | 'tenant_staff' | 'patient_portal'

export type Membership = {
  tenantId: string
  roleName: string
  branchId: string | null
}

export type Me = {
  scope: AuthScope
  user: { id: string; fullName: string }
  memberships: Membership[]
  activeTenantId: string | null
  landing?: AppRoute
  mfa: { enabled: boolean; verifiedInSession: boolean; enrollmentRequired: boolean }
  permissions?: {
    platformPermissions: string[]
    tenantPermissions: string[]
  }
}

export type LoginOutcome =
  | { status: 'ok'; me: Me; landing: AppRoute }
  | { status: 'mfa_required'; challengeId: string }

export type ApiFieldErrors = Record<string, string[]>
