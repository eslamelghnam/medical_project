import type { AppRoute } from '../appRoutes'
import type { Me } from './types'

// Route access is derived only from permissions returned by the server. There
// are no role-name shortcuts: owner clinical access requires the platform-
// controlled ownerClinician capability to be present in tenantPermissions.
const TENANT_ROUTE_PERMISSIONS: Record<AppRoute, readonly string[] | null> = {
  login: null,
  owner: null,
  portal: null,
  dashboard: ['tenant.encounters.create', 'tenant.encounters.support'],
  reception: ['tenant.appointments.read'],
  patients: ['tenant.patients.read'],
  record: ['tenant.encounters.sign'],
  prescriptions: ['tenant.prescriptions.read', 'tenant.prescriptions.sign'],
  labs: ['tenant.labs.read'],
  settings: ['tenant.settings.manage'],
}

function hasAnyTenantPermission(me: Me, route: AppRoute): boolean {
  const required = TENANT_ROUTE_PERMISSIONS[route]
  if (!required) return false
  const granted = me.permissions?.tenantPermissions ?? []
  return required.some((code) => granted.includes(code))
}

export function landingRoute(me: Me): AppRoute {
  if (me.scope === 'platform' && me.mfa.verifiedInSession) return 'owner'
  if (me.scope === 'patient_portal') return 'portal'
  if (me.scope === 'tenant_staff' && me.activeTenantId && !me.mfa.enrollmentRequired) {
    if (me.landing === 'reception' && canAccess('reception', me)) return 'reception'
    if (me.landing === 'settings' && canAccess('settings', me)) return 'settings'
    if (canAccess('dashboard', me)) return 'dashboard'
    if (canAccess('reception', me)) return 'reception'
    if (canAccess('patients', me)) return 'patients'
    if (canAccess('settings', me)) return 'settings'
  }
  return 'login'
}

export function hasPlatformPermission(me: Me | null, code: string): boolean {
  if (!me || me.scope !== 'platform') return false
  return me.permissions?.platformPermissions.includes(code) ?? false
}

export function canAccess(route: AppRoute, me: Me | null): boolean {
  if (!me) return false
  if (route === 'login') return true
  if (route === 'owner') return me.scope === 'platform' && me.mfa.verifiedInSession
  if (route === 'portal') return me.scope === 'patient_portal'

  if (me.scope !== 'tenant_staff' || !me.activeTenantId || me.mfa.enrollmentRequired) return false
  return hasAnyTenantPermission(me, route)
}
