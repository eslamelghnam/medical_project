export const PLATFORM_PERMISSIONS = [
  'platform.audit.view',
  'platform.tenants.view',
  'platform.tenants.manage',
  'platform.plans.view',
  'platform.plans.manage',
  'platform.subscriptions.view',
  'platform.subscriptions.manage',
  'platform.users.view',
  'platform.users.manage',
  'platform.payments.view',
  'platform.payments.manage',
  'platform.invoices.view',
  'platform.invoices.manage',
  'platform.support.manage',
] as const

export const TENANT_PERMISSIONS = [
  'tenant.settings.view',
  'tenant.settings.manage',
  'tenant.staff.view',
  'tenant.staff.manage',
  'tenant.doctors.view',
  'tenant.doctors.manage',
  'tenant.patients.read',
  'tenant.patients.create',
  'tenant.patients.update',
  'tenant.appointments.read',
  'tenant.appointments.create',
  'tenant.appointments.update',
  'tenant.queue.manage',
  'tenant.encounters.read',
  'tenant.encounters.create',
  'tenant.encounters.update',
  'tenant.encounters.sign',
  'tenant.diagnoses.manage',
  'tenant.encounters.support',
  'tenant.vitals.record',
  'tenant.allergies.manage',
  'tenant.allergies.verify',
  'tenant.prescriptions.read',
  'tenant.prescriptions.create',
  'tenant.prescriptions.sign',
  'tenant.prescriptions.check',
  'tenant.labs.read',
  'tenant.labs.order',
  'tenant.labs.record',
  'tenant.labs.verify',
  'tenant.billing.view',
  'tenant.billing.manage',
  'tenant.invoices.view',
  'tenant.invoices.manage',
  'tenant.payments.view',
  'tenant.reports.view',
  'tenant.reports.financial',
  'tenant.portal.manage',
  'tenant.audit.view',
] as const

// Granted to an active tenant_owner only while tenants.owner_clinician_enabled
// is true. This is a resolved capability, never a change to role_permissions.
export const OWNER_CLINICIAN_PERMISSIONS = [
  'tenant.encounters.create',
  'tenant.encounters.update',
  'tenant.encounters.sign',
  'tenant.diagnoses.manage',
  'tenant.vitals.record',
  'tenant.allergies.manage',
  'tenant.allergies.verify',
  'tenant.prescriptions.read',
  'tenant.prescriptions.create',
  'tenant.prescriptions.sign',
  'tenant.prescriptions.check',
  'tenant.labs.read',
  'tenant.labs.order',
  'tenant.labs.record',
  'tenant.labs.verify',
] as const

export const PORTAL_PERMISSIONS = [
  'portal.self.read',
  'portal.instructions.read',
  'portal.prescriptions.read',
  'portal.labs.read',
  'portal.messages.send',
  'portal.billing.read',
] as const

export const PLATFORM_ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  platform_owner: PLATFORM_PERMISSIONS,
  platform_super_admin: PLATFORM_PERMISSIONS.filter(
    (code) => !['platform.payments.manage', 'platform.support.manage'].includes(code),
  ),
}

export const TENANT_ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  tenant_owner: [
    'tenant.settings.view',
    'tenant.settings.manage',
    'tenant.staff.view',
    'tenant.staff.manage',
    'tenant.doctors.view',
    'tenant.doctors.manage',
    'tenant.patients.read',
    'tenant.patients.create',
    'tenant.patients.update',
    'tenant.appointments.read',
    'tenant.appointments.create',
    'tenant.appointments.update',
    'tenant.queue.manage',
    'tenant.encounters.read',
    'tenant.billing.view',
    'tenant.reports.view',
    'tenant.portal.manage',
    'tenant.audit.view',
  ],
  doctor: [
    'tenant.patients.read',
    'tenant.appointments.read',
    'tenant.appointments.update',
    'tenant.encounters.read',
    'tenant.encounters.create',
    'tenant.encounters.update',
    'tenant.encounters.sign',
    'tenant.diagnoses.manage',
    'tenant.vitals.record',
    'tenant.allergies.manage',
    'tenant.allergies.verify',
    'tenant.prescriptions.read',
    'tenant.prescriptions.create',
    'tenant.prescriptions.sign',
    'tenant.prescriptions.check',
    'tenant.labs.read',
    'tenant.labs.order',
    'tenant.labs.record',
    'tenant.labs.verify',
  ],
  receptionist: [
    'tenant.patients.read',
    'tenant.patients.create',
    'tenant.patients.update',
    'tenant.appointments.read',
    'tenant.appointments.create',
    'tenant.appointments.update',
    'tenant.queue.manage',
  ],
  nurse: [
    'tenant.patients.read',
    'tenant.vitals.record',
    'tenant.allergies.manage',
    'tenant.appointments.update',
    'tenant.encounters.support',
    'tenant.labs.record',
  ],
  accountant: [
    'tenant.billing.view',
    'tenant.billing.manage',
    'tenant.invoices.view',
    'tenant.invoices.manage',
    'tenant.payments.view',
    'tenant.reports.financial',
  ],
}

export function hasPermission(granted: readonly string[], required: string): boolean {
  return granted.includes(required)
}

export function applyOverrides(
  basePermissions: readonly string[],
  overrides: Array<{ code: string; effect: 'grant' | 'deny' }>,
): string[] {
  const codes = new Set(basePermissions)
  for (const override of overrides) {
    if (override.effect === 'deny') codes.delete(override.code)
    else codes.add(override.code)
  }
  return [...codes].sort()
}
