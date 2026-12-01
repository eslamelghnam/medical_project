import { describe, expect, it } from 'vitest'
import { canAccess, landingRoute } from '../src/auth/access'
import type { Me } from '../src/auth/types'

function me(permissions: string[], overrides: Partial<Me> = {}): Me {
  return {
    scope: 'tenant_staff',
    user: { id: 'user-1', fullName: 'Synthetic Owner' },
    memberships: [{ tenantId: 'tenant-1', roleName: 'tenant_owner', branchId: null }],
    activeTenantId: 'tenant-1',
    mfa: { enabled: true, verifiedInSession: true, enrollmentRequired: false },
    permissions: { platformPermissions: [], tenantPermissions: permissions },
    ...overrides,
  }
}

const clinicalPermissions = [
  'tenant.settings.manage',
  'tenant.patients.read',
  'tenant.encounters.create',
  'tenant.encounters.sign',
  'tenant.prescriptions.sign',
  'tenant.labs.read',
]

describe('permission-driven route access', () => {
  it('does not grant clinical routes to an owner without the server-side clinical permissions', () => {
    const owner = me(['tenant.settings.manage', 'tenant.patients.read'])
    expect(canAccess('settings', owner)).toBe(true)
    expect(canAccess('record', owner)).toBe(false)
    expect(canAccess('prescriptions', owner)).toBe(false)
    expect(canAccess('labs', owner)).toBe(false)
    expect(landingRoute(owner)).toBe('patients')
  })

  it('grants clinical routes only when the server returns the resolved permissions', () => {
    const owner = me(clinicalPermissions)
    expect(canAccess('record', owner)).toBe(true)
    expect(canAccess('prescriptions', owner)).toBe(true)
    expect(canAccess('labs', owner)).toBe(true)
    expect(canAccess('dashboard', owner)).toBe(true)
  })

  it('denies every tenant route without an active tenant, permissions, or completed MFA enrollment', () => {
    const withoutTenant = me(clinicalPermissions, { activeTenantId: null })
    const withoutPermissions = me([], { permissions: undefined })
    const mfaRequired = me(clinicalPermissions, {
      mfa: { enabled: false, verifiedInSession: false, enrollmentRequired: true },
    })
    for (const candidate of [withoutTenant, withoutPermissions, mfaRequired]) {
      for (const route of ['dashboard', 'reception', 'patients', 'record', 'prescriptions', 'labs', 'settings'] as const) {
        expect(canAccess(route, candidate)).toBe(false)
      }
      expect(landingRoute(candidate)).toBe('login')
    }
  })

  it('never falls back to role names when permissions are absent', () => {
    const ownerWithoutPermissions = me([], { permissions: { platformPermissions: [], tenantPermissions: [] } })
    expect(ownerWithoutPermissions.memberships[0]?.roleName).toBe('tenant_owner')
    expect(canAccess('settings', ownerWithoutPermissions)).toBe(false)
    expect(canAccess('patients', ownerWithoutPermissions)).toBe(false)
  })
})
