import { desc, sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  char,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

// Native PostgreSQL binary payload column. Runtime clinical SQL uses pg bytea
// parameters; the Drizzle mirror must report bytea rather than text.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
})

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}

const auditColumns = {
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}

export const users = pgTable(
  'users',
  {
    userId: uuid('user_id').primaryKey().defaultRandom(),
    primaryEmail: text('primary_email'),
    primaryPhoneE164: varchar('primary_phone_e164', { length: 20 }),
    fullName: text('full_name').notNull(),
    preferredLocale: varchar('preferred_locale', { length: 10 }).notNull().default('ar'),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
    mfaEnabledAt: timestamp('mfa_enabled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('users_primary_email_uq').on(table.primaryEmail),
    uniqueIndex('users_primary_phone_uq').on(table.primaryPhoneE164),
  ],
)

export const identities = pgTable(
  'identities',
  {
    identityId: uuid('identity_id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 20 }).notNull(),
    providerKey: text('provider_key'),
    passwordHash: text('password_hash'),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [uniqueIndex('identities_provider_key_uq').on(table.provider, table.providerKey)],
)

export const platformAdmins = pgTable(
  'platform_admins',
  {
    platformAdminId: uuid('platform_admin_id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'restrict' }),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    grantReason: text('grant_reason').notNull(),
    grantedByAdminId: uuid('granted_by_admin_id').references((): AnyPgColumn => platformAdmins.platformAdminId),
    mfaRequired: boolean('mfa_required').notNull().default(true),
    roleName: varchar('role_name', { length: 40 }).notNull().default('platform_owner'),
    ...timestamps,
  },
  (table) => [uniqueIndex('platform_admins_user_uq').on(table.userId)],
)

export const tenants = pgTable(
  'tenants',
  {
    tenantId: uuid('tenant_id').primaryKey().defaultRandom(),
    displayName: text('display_name').notNull(),
    slug: text('slug').notNull(),
    defaultTimezone: varchar('default_timezone', { length: 64 }).notNull().default('Asia/Riyadh'),
    defaultCurrency: char('default_currency', { length: 3 }).notNull().default('SAR'),
    status: varchar('status', { length: 20 }).notNull().default('trial'),
    countryCode: char('country_code', { length: 2 }),
    ownerClinicianEnabled: boolean('owner_clinician_enabled').notNull().default(false),
    ...timestamps,
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('tenants_slug_uq').on(table.slug)],
)

export const branches = pgTable(
  'branches',
  {
    branchId: uuid('branch_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    code: varchar('code', { length: 80 }),
    address: text('address'),
    phone: varchar('phone', { length: 20 }),
    isMain: boolean('is_main').notNull().default(false),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    ...timestamps,
    ...auditColumns,
  },
  (table) => [
    uniqueIndex('branches_tenant_id_uq').on(table.tenantId, table.branchId),
    uniqueIndex('branches_tenant_name_uq').on(table.tenantId, table.name),
    index('branches_tenant_idx').on(table.tenantId),
  ],
)

export const departments = pgTable(
  'departments',
  {
    departmentId: uuid('department_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').references(() => branches.branchId, { onDelete: 'set null' }),
    name: text('name').notNull(),
    description: text('description'),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    ...timestamps,
    ...auditColumns,
  },
  (table) => [
    uniqueIndex('departments_tenant_id_uq').on(table.tenantId, table.departmentId),
    uniqueIndex('departments_tenant_branch_name_ci_uq').on(table.tenantId, table.branchId, table.name),
    index('departments_tenant_idx').on(table.tenantId),
  ],
)

export const doctors = pgTable(
  'doctors',
  {
    doctorId: uuid('doctor_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    userId: uuid('user_id').references(() => users.userId, { onDelete: 'set null' }),
    branchId: uuid('branch_id').references(() => branches.branchId, { onDelete: 'set null' }),
    departmentId: uuid('department_id').references(() => departments.departmentId, { onDelete: 'set null' }),
    licenseNumber: varchar('license_number', { length: 80 }),
    displayName: text('display_name').notNull(),
    bio: text('bio'),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    ...timestamps,
    ...auditColumns,
  },
  (table) => [
    uniqueIndex('doctors_tenant_id_uq').on(table.tenantId, table.doctorId),
    uniqueIndex('doctors_tenant_license_uq').on(table.tenantId, table.licenseNumber),
    uniqueIndex('doctors_tenant_user_uq').on(table.tenantId, table.userId),
    index('doctors_tenant_idx').on(table.tenantId, table.status),
  ],
)

export const roles = pgTable(
  'roles',
  {
    roleId: uuid('role_id').primaryKey().defaultRandom(),
    scope: varchar('scope', { length: 20 }).notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(false),
    ...timestamps,
  },
  (table) => [uniqueIndex('roles_scope_name_uq').on(table.scope, table.name)],
)

export const permissions = pgTable(
  'permissions',
  {
    permissionId: uuid('permission_id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    scope: varchar('scope', { length: 20 }).notNull(),
    description: text('description'),
    ...timestamps,
  },
  (table) => [uniqueIndex('permissions_code_uq').on(table.code)],
)

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.roleId, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.permissionId, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })],
)

export const tenantMemberships = pgTable(
  'tenant_memberships',
  {
    membershipId: uuid('membership_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'restrict' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.roleId, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').references(() => branches.branchId, { onDelete: 'set null' }),
    departmentId: uuid('department_id').references(() => departments.departmentId, { onDelete: 'set null' }),
    jobTitle: text('job_title'),
    status: varchar('status', { length: 20 }).notNull().default('invited'),
    invitedBy: uuid('invited_by').references(() => users.userId, { onDelete: 'set null' }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('tenant_memberships_active_uq')
      .on(table.tenantId, table.userId)
      .where(sql`${table.status} = 'active'`),
    index('tenant_memberships_user_idx').on(table.userId, table.status),
    index('tenant_memberships_tenant_role_idx').on(table.tenantId, table.roleId),
  ],
)

export const userPermissionOverrides = pgTable(
  'user_permission_overrides',
  {
    overrideId: uuid('override_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'restrict' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.permissionId, { onDelete: 'restrict' }),
    effect: varchar('effect', { length: 10 }).notNull(),
    ...timestamps,
    createdBy: uuid('created_by'),
  },
  (table) => [
    uniqueIndex('user_permission_overrides_uq').on(table.tenantId, table.userId, table.permissionId),
  ],
)

export const clinicSettings = pgTable(
  'clinic_settings',
  {
    settingId: uuid('setting_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').references(() => branches.branchId, { onDelete: 'cascade' }),
    settingsJson: jsonb('settings_json').notNull().default({}),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('clinic_settings_tenant_global_uq').on(table.tenantId).where(sql`${table.branchId} IS NULL`),
    uniqueIndex('clinic_settings_tenant_branch_uq').on(table.tenantId, table.branchId),
  ],
)

export const auditLogs = pgTable(
  'audit_logs',
  {
    auditId: uuid('audit_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    userId: uuid('user_id').references(() => users.userId, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: varchar('entity_type', { length: 80 }).notNull(),
    entityId: uuid('entity_id'),
    patientId: uuid('patient_id'),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    reason: text('reason'),
    requestId: varchar('request_id', { length: 128 }),
    ipHash: varchar('ip_hash', { length: 128 }),
    userAgentHash: varchar('user_agent_hash', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_tenant_created_idx').on(table.tenantId, table.createdAt),
    index('audit_logs_tenant_patient_idx').on(table.tenantId, table.patientId, table.createdAt),
  ],
)

export const platformAuditLogs = pgTable(
  'platform_audit_logs',
  {
    auditId: uuid('audit_id').primaryKey().defaultRandom(),
    adminId: uuid('admin_id').references(() => platformAdmins.platformAdminId, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: varchar('target_type', { length: 80 }).notNull(),
    targetId: text('target_id'),
    reason: text('reason'),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    ipHash: varchar('ip_hash', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('platform_audit_logs_admin_created_idx').on(table.adminId, table.createdAt)],
)

export const sessions = pgTable(
  'sessions',
  {
    sessionId: uuid('session_id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    csrfHash: text('csrf_hash'),
    challengeHash: text('challenge_hash'),
    scope: varchar('scope', { length: 20 }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('active'),
    activeTenantId: uuid('active_tenant_id').references(() => tenants.tenantId, { onDelete: 'set null' }),
    mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp('absolute_expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ipHash: varchar('ip_hash', { length: 128 }),
    userAgentHash: varchar('user_agent_hash', { length: 128 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('sessions_token_hash_uq').on(table.tokenHash),
    uniqueIndex('sessions_challenge_hash_uq').on(table.challengeHash),
    index('sessions_user_status_idx').on(table.userId, table.status),
    index('sessions_expires_idx').on(table.expiresAt),
  ],
)

export const mfaTotp = pgTable('mfa_totp', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.userId, { onDelete: 'cascade' }),
  secretEncrypted: text('secret_encrypted').notNull(),
  enabledAt: timestamp('enabled_at', { withTimezone: true }),
  lastUsedStep: bigint('last_used_step', { mode: 'number' }),
  ...timestamps,
})

export const mfaRecoveryCodes = pgTable(
  'mfa_recovery_codes',
  {
    codeId: uuid('code_id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('mfa_recovery_codes_hash_uq').on(table.codeHash),
    index('mfa_recovery_codes_user_idx').on(table.userId, table.usedAt),
  ],
)

export const portalOtpCodes = pgTable(
  'portal_otp_codes',
  {
    otpId: uuid('otp_id').primaryKey().defaultRandom(),
    providerKeyHash: text('provider_key_hash').notNull(),
    codeHash: text('code_hash').notNull(),
    purpose: varchar('purpose', { length: 32 }).notNull().default('portal_login'),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('portal_otp_lookup_idx').on(table.providerKeyHash, table.createdAt)],
)

export const patientPortalAccess = pgTable(
  'patient_portal_access',
  {
    accessId: uuid('access_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    relationshipCode: varchar('relationship_code', { length: 32 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    verifiedByStaffId: uuid('verified_by_staff_id').references(() => users.userId, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('patient_portal_access_user_idx').on(table.userId, table.status),
    index('patient_portal_access_tenant_patient_idx').on(table.tenantId, table.patientId),
  ],
)

export const subscriptionPlans = pgTable(
  'subscription_plans',
  {
    planId: uuid('plan_id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 64 }).notNull(),
    name: text('name').notNull(),
    description: text('description'),
    billingInterval: varchar('billing_interval', { length: 16 }).notNull().default('monthly'),
    priceMinor: bigint('price_minor', { mode: 'number' }).notNull().default(0),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('SAR'),
    trialDays: integer('trial_days').notNull().default(14),
    featuresJson: jsonb('features_json').notNull().default([]),
    limitsJson: jsonb('limits_json').notNull().default({}),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('subscription_plans_code_uq').on(sql`lower(${table.code})`),
    index('subscription_plans_status_idx').on(table.status, table.name),
  ],
)

export const tenantSubscriptions = pgTable(
  'tenant_subscriptions',
  {
    subscriptionId: uuid('subscription_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    planId: uuid('plan_id').notNull().references(() => subscriptionPlans.planId, { onDelete: 'restrict' }),
    status: varchar('status', { length: 20 }).notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    reason: text('reason'),
    previousSubscriptionId: uuid('previous_subscription_id'),
    createdByAdminId: uuid('created_by_admin_id').references(() => platformAdmins.platformAdminId, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('tenant_subscriptions_current_uq')
      .on(table.tenantId)
      .where(sql`${table.status} IN ('trial', 'active', 'grace')`),
    index('tenant_subscriptions_tenant_created_idx').on(table.tenantId, table.createdAt),
  ],
)

export const subscriptionHistory = pgTable(
  'subscription_history',
  {
    historyId: uuid('history_id').primaryKey().defaultRandom(),
    subscriptionId: uuid('subscription_id').references(() => tenantSubscriptions.subscriptionId, { onDelete: 'set null' }),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    planId: uuid('plan_id').references(() => subscriptionPlans.planId, { onDelete: 'set null' }),
    action: text('action').notNull(),
    fromStatus: varchar('from_status', { length: 20 }),
    toStatus: varchar('to_status', { length: 20 }),
    reason: text('reason').notNull(),
    actorAdminId: uuid('actor_admin_id').references(() => platformAdmins.platformAdminId, { onDelete: 'set null' }),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('subscription_history_tenant_idx').on(table.tenantId, table.createdAt),
    index('subscription_history_subscription_idx').on(table.subscriptionId, table.createdAt),
  ],
)

export const tenantStatusHistory = pgTable(
  'tenant_status_history',
  {
    historyId: uuid('history_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    fromStatus: varchar('from_status', { length: 20 }),
    toStatus: varchar('to_status', { length: 20 }).notNull(),
    reason: text('reason').notNull(),
    actorAdminId: uuid('actor_admin_id').references(() => platformAdmins.platformAdminId, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('tenant_status_history_tenant_idx').on(table.tenantId, table.createdAt)],
)

export const accountActivations = pgTable(
  'account_activations',
  {
    activationId: uuid('activation_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.userId, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    purpose: varchar('purpose', { length: 32 }).notNull().default('tenant_owner_activation'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    invitedByAdminId: uuid('invited_by_admin_id').references(() => platformAdmins.platformAdminId, { onDelete: 'set null' }),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.userId, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('account_activations_user_idx').on(table.userId, table.createdAt)],
)

// Phase 6 clinical core. Runtime queries use explicit parameterized SQL; these
// definitions keep the Drizzle mirror aligned with migrations 0007 and 0008.
// Composite FKs are declared with foreignKey(); single-column .references() is
// kept only where the migration actually created a single-column FK.
export const mrnCounters = pgTable('mrn_counters', {
  tenantId: uuid('tenant_id').primaryKey().references(() => tenants.tenantId, { onDelete: 'restrict' }),
  nextValue: bigint('next_value', { mode: 'number' }).notNull().default(1),
})

export const patients = pgTable(
  'patients',
  {
    patientId: uuid('patient_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    mrn: varchar('mrn', { length: 32 }).notNull(),
    fullName: text('full_name').notNull(),
    phoneE164: varchar('phone_e164', { length: 20 }),
    email: varchar('email', { length: 254 }),
    address: text('address'),
    dateOfBirth: date('date_of_birth'),
    genderCode: varchar('gender_code', { length: 20 }),
    bloodTypeCode: varchar('blood_type_code', { length: 5 }),
    nationalIdHash: varchar('national_id_hash', { length: 64 }),
    // Migration column is bytea. It holds an encrypted payload, never plaintext.
    nationalIdEncrypted: bytea('national_id_encrypted'),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    primaryPhysicianId: uuid('primary_physician_id'),
    registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
    ...auditColumns,
  },
  (table) => [
    unique('patients_tenant_patient_uq').on(table.tenantId, table.patientId),
    uniqueIndex('patients_tenant_mrn_uq')
      .on(table.tenantId, table.mrn)
      .where(sql`${table.deletedAt} IS NULL`),
    uniqueIndex('patients_tenant_national_id_uq')
      .on(table.tenantId, table.nationalIdHash)
      .where(sql`${table.nationalIdHash} IS NOT NULL AND ${table.deletedAt} IS NULL`),
    index('patients_tenant_name_idx').on(table.tenantId, sql`lower(${table.fullName})`),
    index('patients_tenant_created_idx').on(table.tenantId, desc(table.createdAt), desc(table.patientId)),
    index('patients_tenant_phone_idx').on(table.tenantId, table.phoneE164),
    index('patients_tenant_status_idx').on(table.tenantId, table.status),
    index('patients_tenant_primary_physician_idx')
      .on(table.tenantId, table.primaryPhysicianId)
      .where(sql`${table.primaryPhysicianId} IS NOT NULL`),
    // In SQL the delete action is SET NULL (primary_physician_id) so tenant_id
    // stays NOT NULL; Drizzle cannot express the column list, only the action.
    foreignKey({
      name: 'patients_primary_physician_fk',
      columns: [table.tenantId, table.primaryPhysicianId],
      foreignColumns: [doctors.tenantId, doctors.doctorId],
    }).onDelete('set null'),
  ],
)

export const appointments = pgTable(
  'appointments',
  {
    appointmentId: uuid('appointment_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    doctorId: uuid('doctor_id'),
    branchId: uuid('branch_id'),
    departmentId: uuid('department_id'),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    status: varchar('status', { length: 24 }).notNull().default('scheduled'),
    appointmentType: varchar('appointment_type', { length: 40 }).notNull().default('consultation'),
    reason: text('reason'),
    notes: text('notes'),
    room: varchar('room', { length: 32 }),
    queueNumber: varchar('queue_number', { length: 16 }),
    bookedBy: uuid('booked_by'),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    version: integer('version').notNull().default(1),
    ...timestamps,
    ...auditColumns,
  },
  (table) => [
    unique('appointments_tenant_appointment_uq').on(table.tenantId, table.appointmentId),
    uniqueIndex('appointments_doctor_start_uq')
      .on(table.tenantId, table.doctorId, table.startAt)
      .where(sql`${table.doctorId} IS NOT NULL AND ${table.status} NOT IN ('cancelled', 'no_show')`),
    index('appointments_tenant_start_idx').on(table.tenantId, desc(table.startAt)),
    index('appointments_tenant_doctor_status_idx').on(table.tenantId, table.doctorId, table.status, table.startAt),
    index('appointments_tenant_branch_queue_idx').on(table.tenantId, table.branchId, table.queueNumber),
    index('appointments_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.startAt)),
    foreignKey({
      name: 'appointments_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'appointments_doctor_fk',
      columns: [table.tenantId, table.doctorId],
      foreignColumns: [doctors.tenantId, doctors.doctorId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'appointments_branch_fk',
      columns: [table.tenantId, table.branchId],
      foreignColumns: [branches.tenantId, branches.branchId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'appointments_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.departmentId],
    }).onDelete('restrict'),
  ],
)

export const appointmentStatusEvents = pgTable(
  'appointment_status_events',
  {
    eventId: uuid('event_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    appointmentId: uuid('appointment_id').notNull(),
    fromStatus: varchar('from_status', { length: 24 }),
    toStatus: varchar('to_status', { length: 24 }).notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    requestId: varchar('request_id', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('appointment_status_events_appointment_idx').on(table.tenantId, table.appointmentId, table.createdAt),
    foreignKey({
      name: 'appointment_status_events_appointment_tenant_fk',
      columns: [table.tenantId, table.appointmentId],
      foreignColumns: [appointments.tenantId, appointments.appointmentId],
    }).onDelete('restrict'),
  ],
)

export const encounters = pgTable(
  'encounters',
  {
    encounterId: uuid('encounter_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    appointmentId: uuid('appointment_id'),
    branchId: uuid('branch_id'),
    departmentId: uuid('department_id'),
    doctorId: uuid('doctor_id'),
    encounterType: varchar('encounter_type', { length: 40 }).notNull().default('consultation'),
    reason: text('reason'),
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    signedBy: uuid('signed_by'),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    ...timestamps,
    ...auditColumns,
  },
  (table) => [
    uniqueIndex('encounters_tenant_appointment_uq')
      .on(table.tenantId, table.appointmentId)
      .where(sql`${table.appointmentId} IS NOT NULL`),
    index('encounters_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.startedAt)),
    index('encounters_tenant_doctor_idx').on(table.tenantId, table.doctorId, desc(table.startedAt)),
    index('encounters_tenant_status_idx').on(table.tenantId, table.status, desc(table.startedAt)),
    foreignKey({
      name: 'encounters_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'encounters_appointment_fk',
      columns: [table.tenantId, table.appointmentId],
      foreignColumns: [appointments.tenantId, appointments.appointmentId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'encounters_doctor_fk',
      columns: [table.tenantId, table.doctorId],
      foreignColumns: [doctors.tenantId, doctors.doctorId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'encounters_branch_fk',
      columns: [table.tenantId, table.branchId],
      foreignColumns: [branches.tenantId, branches.branchId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'encounters_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.departmentId],
    }).onDelete('restrict'),
  ],
)

export const encounterNotes = pgTable(
  'encounter_notes',
  {
    noteId: uuid('note_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    encounterId: uuid('encounter_id').notNull(),
    patientId: uuid('patient_id').notNull(),
    noteType: varchar('note_type', { length: 40 }).notNull(),
    body: text('body').notNull(),
    authoredBy: uuid('authored_by'),
    authoredAt: timestamp('authored_at', { withTimezone: true }).notNull().defaultNow(),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    supersedesId: uuid('supersedes_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('encounter_notes_tenant_note_uq').on(table.tenantId, table.noteId),
    index('encounter_notes_tenant_encounter_idx').on(table.tenantId, table.encounterId, table.createdAt),
    index('encounter_notes_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.createdAt)),
    foreignKey({
      name: 'encounter_notes_encounter_tenant_fk',
      columns: [table.tenantId, table.encounterId],
      foreignColumns: [encounters.tenantId, encounters.encounterId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'encounter_notes_supersedes_fk',
      columns: [table.tenantId, table.supersedesId],
      foreignColumns: [table.tenantId, table.noteId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'encounter_notes_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
  ],
)

export const diagnoses = pgTable(
  'diagnoses',
  {
    diagnosisId: uuid('diagnosis_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    encounterId: uuid('encounter_id').notNull(),
    codeSystem: varchar('code_system', { length: 20 }).notNull().default('ICD-10'),
    code: varchar('code', { length: 20 }),
    description: text('description').notNull(),
    clinicalStatus: varchar('clinical_status', { length: 20 }).notNull().default('active'),
    certaintyCode: varchar('certainty_code', { length: 20 }),
    onsetDate: date('onset_date'),
    isPrimary: boolean('is_primary').notNull().default(false),
    recordedBy: uuid('recorded_by'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    supersedesId: uuid('supersedes_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('diagnoses_tenant_diagnosis_uq').on(table.tenantId, table.diagnosisId),
    index('diagnoses_tenant_encounter_idx').on(table.tenantId, table.encounterId, table.createdAt),
    index('diagnoses_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.recordedAt)),
    foreignKey({
      name: 'diagnoses_encounter_tenant_fk',
      columns: [table.tenantId, table.encounterId],
      foreignColumns: [encounters.tenantId, encounters.encounterId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'diagnoses_supersedes_fk',
      columns: [table.tenantId, table.supersedesId],
      foreignColumns: [table.tenantId, table.diagnosisId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'diagnoses_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
  ],
)

export const prescriptions = pgTable(
  'prescriptions',
  {
    prescriptionId: uuid('prescription_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    encounterId: uuid('encounter_id').notNull(),
    prescriberId: uuid('prescriber_id'),
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    prescribedAt: timestamp('prescribed_at', { withTimezone: true }).notNull().defaultNow(),
    signedBy: uuid('signed_by'),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    notes: text('notes'),
    reason: text('reason'),
    amendsPrescriptionId: uuid('amends_prescription_id'),
    ...timestamps,
  },
  (table) => [
    unique('prescriptions_tenant_prescription_uq').on(table.tenantId, table.prescriptionId),
    index('prescriptions_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.prescribedAt)),
    index('prescriptions_tenant_status_idx').on(table.tenantId, table.status, desc(table.prescribedAt)),
    index('prescriptions_tenant_encounter_idx').on(table.tenantId, table.encounterId),
    foreignKey({
      name: 'prescriptions_encounter_tenant_fk',
      columns: [table.tenantId, table.encounterId],
      foreignColumns: [encounters.tenantId, encounters.encounterId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'prescriptions_amends_fk',
      columns: [table.tenantId, table.amendsPrescriptionId],
      foreignColumns: [table.tenantId, table.prescriptionId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'prescriptions_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
  ],
)

export const medications = pgTable(
  'medications',
  {
    medicationId: uuid('medication_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    code: varchar('code', { length: 64 }).notNull(),
    displayName: varchar('display_name', { length: 200 }).notNull(),
    genericName: varchar('generic_name', { length: 200 }).notNull(),
    strength: varchar('strength', { length: 100 }),
    formCode: varchar('form_code', { length: 40 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('medications_tenant_medication_uq').on(table.tenantId, table.medicationId),
    unique('medications_tenant_code_uq').on(table.tenantId, table.code),
    index('medications_tenant_active_idx').on(table.tenantId, table.isActive, table.displayName),
  ],
)

export const prescriptionItems = pgTable(
  'prescription_items',
  {
    itemId: uuid('item_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    prescriptionId: uuid('prescription_id').notNull(),
    medicationId: uuid('medication_id'),
    medicationName: text('medication_name').notNull(),
    strength: text('strength'),
    dose: text('dose').notNull(),
    routeCode: varchar('route_code', { length: 40 }).notNull(),
    frequencyCode: varchar('frequency_code', { length: 40 }).notNull(),
    durationDays: integer('duration_days'),
    quantity: integer('quantity'),
    instructions: text('instructions'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('prescription_items_tenant_prescription_idx').on(table.tenantId, table.prescriptionId),
    index('prescription_items_tenant_medication_idx')
      .on(table.tenantId, table.medicationId)
      .where(sql`${table.medicationId} IS NOT NULL`),
    foreignKey({
      name: 'prescription_items_prescription_tenant_fk',
      columns: [table.tenantId, table.prescriptionId],
      foreignColumns: [prescriptions.tenantId, prescriptions.prescriptionId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'prescription_items_medication_fk',
      columns: [table.tenantId, table.medicationId],
      foreignColumns: [medications.tenantId, medications.medicationId],
    }).onDelete('restrict'),
  ],
)

export const contraindicationChecks = pgTable(
  'contraindication_checks',
  {
    checkId: uuid('check_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    prescriptionId: uuid('prescription_id').notNull(),
    medicationId: uuid('medication_id'),
    medicationName: varchar('medication_name', { length: 200 }).notNull(),
    resultCode: varchar('result_code', { length: 10 }).notNull(),
    detailCode: varchar('detail_code', { length: 40 }).notNull(),
    reason: text('reason'),
    checkedBy: uuid('checked_by'),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
    requestId: varchar('request_id', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('contraindication_checks_tenant_check_uq').on(table.tenantId, table.checkId),
    index('contraindication_checks_tenant_prescription_idx').on(
      table.tenantId,
      table.prescriptionId,
      desc(table.checkedAt),
    ),
    index('contraindication_checks_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.checkedAt)),
    foreignKey({
      name: 'contraindication_checks_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'contraindication_checks_prescription_fk',
      columns: [table.tenantId, table.prescriptionId],
      foreignColumns: [prescriptions.tenantId, prescriptions.prescriptionId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'contraindication_checks_medication_fk',
      columns: [table.tenantId, table.medicationId],
      foreignColumns: [medications.tenantId, medications.medicationId],
    }).onDelete('restrict'),
  ],
)

export const labOrders = pgTable(
  'lab_orders',
  {
    labOrderId: uuid('lab_order_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    encounterId: uuid('encounter_id'),
    orderedBy: uuid('ordered_by'),
    testName: text('test_name').notNull(),
    testCode: varchar('test_code', { length: 40 }),
    priorityCode: varchar('priority_code', { length: 20 }).notNull().default('routine'),
    status: varchar('status', { length: 20 }).notNull().default('ordered'),
    notes: text('notes'),
    orderedAt: timestamp('ordered_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    ...timestamps,
  },
  (table) => [
    unique('lab_orders_tenant_lab_order_uq').on(table.tenantId, table.labOrderId),
    index('lab_orders_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.orderedAt)),
    index('lab_orders_tenant_status_idx').on(table.tenantId, table.status, desc(table.orderedAt)),
    index('lab_orders_tenant_encounter_idx').on(table.tenantId, table.encounterId),
    foreignKey({
      name: 'lab_orders_encounter_tenant_fk',
      columns: [table.tenantId, table.encounterId],
      foreignColumns: [encounters.tenantId, encounters.encounterId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'lab_orders_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
  ],
)

export const labOrderEvents = pgTable(
  'lab_order_events',
  {
    eventId: uuid('event_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    labOrderId: uuid('lab_order_id').notNull(),
    fromStatus: varchar('from_status', { length: 20 }),
    toStatus: varchar('to_status', { length: 20 }).notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    requestId: varchar('request_id', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lab_order_events_order_idx').on(table.tenantId, table.labOrderId, table.createdAt),
    foreignKey({
      name: 'lab_order_events_lab_order_tenant_fk',
      columns: [table.tenantId, table.labOrderId],
      foreignColumns: [labOrders.tenantId, labOrders.labOrderId],
    }).onDelete('restrict'),
  ],
)

export const labResults = pgTable(
  'lab_results',
  {
    resultId: uuid('result_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    labOrderId: uuid('lab_order_id').notNull(),
    testCode: varchar('test_code', { length: 40 }),
    valueText: text('value_text').notNull(),
    unit: varchar('unit', { length: 40 }),
    referenceRange: varchar('reference_range', { length: 120 }),
    flagCode: varchar('flag_code', { length: 16 }).notNull().default('normal'),
    status: varchar('status', { length: 16 }).notNull().default('preliminary'),
    recordedBy: uuid('recorded_by'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    verifiedBy: uuid('verified_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    supersedesId: uuid('supersedes_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('lab_results_tenant_result_uq').on(table.tenantId, table.resultId),
    index('lab_results_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.recordedAt)),
    index('lab_results_tenant_order_idx').on(table.tenantId, table.labOrderId, desc(table.recordedAt)),
    index('lab_results_tenant_supersedes_idx')
      .on(table.tenantId, table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    foreignKey({
      name: 'lab_results_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'lab_results_order_fk',
      columns: [table.tenantId, table.labOrderId],
      foreignColumns: [labOrders.tenantId, labOrders.labOrderId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'lab_results_supersedes_fk',
      columns: [table.tenantId, table.supersedesId],
      foreignColumns: [table.tenantId, table.resultId],
    }).onDelete('restrict'),
  ],
)

export const portalMessages = pgTable(
  'portal_messages',
  {
    messageId: uuid('message_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    senderRole: varchar('sender_role', { length: 16 }).notNull(),
    senderUserId: uuid('sender_user_id'),
    subject: varchar('subject', { length: 200 }),
    body: text('body').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('portal_messages_tenant_message_uq').on(table.tenantId, table.messageId),
    index('portal_messages_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.sentAt)),
    foreignKey({
      name: 'portal_messages_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
  ],
)

export const accessLogs = pgTable(
  'access_logs',
  {
    accessId: uuid('access_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    userId: uuid('user_id'),
    patientId: uuid('patient_id').notNull(),
    endpoint: varchar('endpoint', { length: 200 }).notNull(),
    purposeCode: varchar('purpose_code', { length: 40 }).notNull(),
    requestId: varchar('request_id', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('access_logs_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.createdAt)),
    foreignKey({
      name: 'access_logs_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
  ],
)

// Phase 7 records. Runtime queries use explicit parameterized SQL; these
// definitions mirror migration 0009. Composite FKs are declared with
// foreignKey() so the tenant column can never be omitted from a clinical link.
export const allergies = pgTable(
  'allergies',
  {
    allergyId: uuid('allergy_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    substance: varchar('substance', { length: 200 }).notNull(),
    reaction: text('reaction'),
    severityCode: varchar('severity_code', { length: 20 }).notNull(),
    criticalFlag: boolean('critical_flag').notNull().default(false),
    verifiedBy: uuid('verified_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    recordedBy: uuid('recorded_by'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    supersedesId: uuid('supersedes_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('allergies_tenant_allergy_uq').on(table.tenantId, table.allergyId),
    index('allergies_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.recordedAt)),
    index('allergies_tenant_supersedes_idx').on(table.tenantId, table.supersedesId),
    foreignKey({
      name: 'allergies_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'allergies_supersedes_fk',
      columns: [table.tenantId, table.supersedesId],
      foreignColumns: [table.tenantId, table.allergyId],
    }).onDelete('restrict'),
  ],
)

export const observations = pgTable(
  'observations',
  {
    observationId: uuid('observation_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    encounterId: uuid('encounter_id'),
    code: varchar('code', { length: 40 }).notNull(),
    valueText: text('value_text').notNull(),
    unit: varchar('unit', { length: 20 }),
    sourceCode: varchar('source_code', { length: 10 }).notNull().default('real'),
    recordedBy: uuid('recorded_by'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    supersedesId: uuid('supersedes_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('observations_tenant_observation_uq').on(table.tenantId, table.observationId),
    index('observations_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.recordedAt)),
    index('observations_tenant_encounter_idx').on(table.tenantId, table.encounterId),
    index('observations_tenant_supersedes_idx').on(table.tenantId, table.supersedesId),
    foreignKey({
      name: 'observations_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'observations_supersedes_fk',
      columns: [table.tenantId, table.supersedesId],
      foreignColumns: [table.tenantId, table.observationId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'observations_encounter_fk',
      columns: [table.tenantId, table.encounterId],
      foreignColumns: [encounters.tenantId, encounters.encounterId],
    }).onDelete('restrict'),
  ],
)

export const fileObjects = pgTable(
  'file_objects',
  {
    fileId: uuid('file_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    storageBucket: varchar('storage_bucket', { length: 120 }).notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    checksumSha256: varchar('checksum_sha256', { length: 64 }).notNull(),
    scanStatus: varchar('scan_status', { length: 16 }).notNull().default('pending'),
    uploadStatus: varchar('upload_status', { length: 16 }).notNull().default('registered'),
    uploadedBy: uuid('uploaded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('file_objects_tenant_file_uq').on(table.tenantId, table.fileId),
    uniqueIndex('file_objects_storage_key_uq').on(table.storageKey),
  ],
)

export const patientDocuments = pgTable(
  'patient_documents',
  {
    documentId: uuid('document_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    patientId: uuid('patient_id').notNull(),
    fileId: uuid('file_id').notNull(),
    categoryCode: varchar('category_code', { length: 40 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    documentDate: date('document_date'),
    isConfidential: boolean('is_confidential').notNull().default(false),
    linkedBy: uuid('linked_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('patient_documents_tenant_document_uq').on(table.tenantId, table.documentId),
    index('patient_documents_tenant_patient_idx').on(table.tenantId, table.patientId, desc(table.createdAt)),
    foreignKey({
      name: 'patient_documents_patient_fk',
      columns: [table.tenantId, table.patientId],
      foreignColumns: [patients.tenantId, patients.patientId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'patient_documents_file_fk',
      columns: [table.tenantId, table.fileId],
      foreignColumns: [fileObjects.tenantId, fileObjects.fileId],
    }).onDelete('restrict'),
  ],
)

// Phase 9 billing foundation. Runtime SQL is explicit and parameterized; these
// mirrors keep the generated contract aligned with migration 0011. None of
// these tables has a card, PAN, CVV or bank-account column.
export const billingInvoices = pgTable(
  'billing_invoices',
  {
    invoiceId: uuid('invoice_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => tenantSubscriptions.subscriptionId, { onDelete: 'restrict' }),
    planId: uuid('plan_id').notNull().references(() => subscriptionPlans.planId, { onDelete: 'restrict' }),
    invoiceNo: varchar('invoice_no', { length: 32 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    currencyCode: char('currency_code', { length: 3 }).notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    dueAt: timestamp('due_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    providerCode: varchar('provider_code', { length: 32 }),
    providerPaymentRef: varchar('provider_payment_ref', { length: 255 }),
    notes: text('notes'),
    createdByAdminId: uuid('created_by_admin_id').references(() => platformAdmins.platformAdminId, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('billing_invoices_tenant_invoice_uq').on(table.tenantId, table.invoiceId),
    unique('billing_invoices_subscription_period_uq').on(table.subscriptionId, table.periodStart, table.periodEnd),
    unique('billing_invoices_no_uq').on(table.invoiceNo),
    index('billing_invoices_tenant_status_idx').on(table.tenantId, table.status, table.issuedAt),
    index('billing_invoices_owner_status_idx').on(table.status, table.issuedAt),
    index('billing_invoices_subscription_idx').on(table.subscriptionId, table.periodStart),
  ],
)

export const paymentAttempts = pgTable(
  'payment_attempts',
  {
    attemptId: uuid('attempt_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id').notNull(),
    attemptNo: integer('attempt_no').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    providerCode: varchar('provider_code', { length: 32 }).notNull(),
    providerPaymentRef: varchar('provider_payment_ref', { length: 255 }),
    idempotencyKey: varchar('idempotency_key', { length: 255 }).notNull(),
    failureCode: varchar('failure_code', { length: 80 }),
    failureMessage: text('failure_message'),
    attemptedAt: timestamp('attempted_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('payment_attempts_tenant_attempt_uq').on(table.tenantId, table.attemptId),
    unique('payment_attempts_invoice_no_uq').on(table.invoiceId, table.attemptNo),
    unique('payment_attempts_idempotency_uq').on(table.providerCode, table.idempotencyKey),
    index('payment_attempts_tenant_invoice_idx').on(table.tenantId, table.invoiceId, table.attemptedAt),
    foreignKey({
      name: 'payment_attempts_invoice_fk',
      columns: [table.tenantId, table.invoiceId],
      foreignColumns: [billingInvoices.tenantId, billingInvoices.invoiceId],
    }).onDelete('restrict'),
  ],
)

export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    eventId: uuid('event_id').primaryKey().defaultRandom(),
    providerCode: varchar('provider_code', { length: 32 }).notNull(),
    providerEventId: varchar('provider_event_id', { length: 255 }).notNull(),
    eventType: varchar('event_type', { length: 120 }).notNull(),
    payloadHash: char('payload_hash', { length: 64 }).notNull(),
    tenantId: uuid('tenant_id').references(() => tenants.tenantId, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id'),
    processingStatus: varchar('processing_status', { length: 20 }).notNull().default('received'),
    failureReason: text('failure_reason'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (table) => [
    unique('payment_webhook_events_provider_event_uq').on(table.providerCode, table.providerEventId),
    index('payment_webhook_events_provider_idx').on(table.providerCode, table.receivedAt),
    foreignKey({
      name: 'payment_webhook_events_invoice_fk',
      columns: [table.tenantId, table.invoiceId],
      foreignColumns: [billingInvoices.tenantId, billingInvoices.invoiceId],
    }).onDelete('restrict'),
  ],
)

export const billingRefunds = pgTable(
  'billing_refunds',
  {
    refundId: uuid('refund_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id').notNull(),
    attemptId: uuid('attempt_id'),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currencyCode: char('currency_code', { length: 3 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('requested'),
    reason: text('reason').notNull(),
    providerCode: varchar('provider_code', { length: 32 }).notNull(),
    providerRefundRef: varchar('provider_refund_ref', { length: 255 }),
    idempotencyKey: varchar('idempotency_key', { length: 255 }).notNull(),
    requestedByAdminId: uuid('requested_by_admin_id').references(() => platformAdmins.platformAdminId, {
      onDelete: 'set null',
    }),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('billing_refunds_tenant_refund_uq').on(table.tenantId, table.refundId),
    unique('billing_refunds_idempotency_uq').on(table.providerCode, table.idempotencyKey),
    index('billing_refunds_tenant_invoice_idx').on(table.tenantId, table.invoiceId, table.requestedAt),
    foreignKey({
      name: 'billing_refunds_invoice_fk',
      columns: [table.tenantId, table.invoiceId],
      foreignColumns: [billingInvoices.tenantId, billingInvoices.invoiceId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'billing_refunds_attempt_fk',
      columns: [table.tenantId, table.attemptId],
      foreignColumns: [paymentAttempts.tenantId, paymentAttempts.attemptId],
    }).onDelete('restrict'),
  ],
)

export const billingNotificationOutbox = pgTable(
  'billing_notification_outbox',
  {
    outboxId: uuid('outbox_id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.tenantId, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id'),
    subscriptionId: uuid('subscription_id'),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    channel: varchar('channel', { length: 16 }).notNull().default('internal'),
    payloadJson: jsonb('payload_json').notNull().default({}),
    dedupeKey: varchar('dedupe_key', { length: 255 }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('billing_notification_outbox_tenant_uq').on(table.tenantId, table.dedupeKey),
    index('billing_notification_outbox_pending_idx')
      .on(table.status, table.nextAttemptAt)
      .where(sql`${table.status} IN ('pending', 'failed')`),
    index('billing_notification_outbox_tenant_idx').on(table.tenantId, table.createdAt),
    foreignKey({
      name: 'billing_notification_outbox_invoice_fk',
      columns: [table.tenantId, table.invoiceId],
      foreignColumns: [billingInvoices.tenantId, billingInvoices.invoiceId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'billing_notification_outbox_subscription_fk',
      columns: [table.tenantId, table.subscriptionId],
      foreignColumns: [tenantSubscriptions.tenantId, tenantSubscriptions.subscriptionId],
    }).onDelete('restrict'),
  ],
)

export const billingIntegrityTriggers = [
  { table: 'billing_invoices', name: 'billing_invoices_immutable', event: 'UPDATE', functionName: 'reject_billing_invoice_mutation' },
  { table: 'billing_invoices', name: 'billing_invoices_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'payment_attempts', name: 'payment_attempts_terminal_immutable', event: 'UPDATE', functionName: 'reject_payment_attempt_mutation' },
  { table: 'payment_attempts', name: 'payment_attempts_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'payment_webhook_events', name: 'payment_webhook_events_ledger_immutable', event: 'UPDATE', functionName: 'reject_webhook_event_mutation' },
  { table: 'payment_webhook_events', name: 'payment_webhook_events_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'billing_refunds', name: 'billing_refunds_terminal_immutable', event: 'UPDATE', functionName: 'reject_billing_refund_mutation' },
  { table: 'billing_refunds', name: 'billing_refunds_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'billing_refunds', name: 'billing_refunds_limit', event: 'UPDATE', functionName: 'enforce_billing_refund_limit' },
  { table: 'billing_notification_outbox', name: 'billing_notification_outbox_identity_immutable', event: 'UPDATE', functionName: 'reject_billing_notification_mutation' },
  { table: 'billing_notification_outbox', name: 'billing_notification_outbox_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
] as const

/**
 * Database-level integrity triggers introduced/finalized by 0007-0011. Drizzle
 * has no trigger builder, so this exported mirror lets the
 * migration verification test compare expected names/events/functions with
 * pg_trigger.
 */
export const clinicalIntegrityTriggers = [
  { table: 'allergies', name: 'allergies_verification_only', event: 'UPDATE', functionName: 'allow_allergy_verification_only' },
  { table: 'allergies', name: 'allergies_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'observations', name: 'observations_append_only', event: 'UPDATE', functionName: 'reject_append_only_mutation' },
  { table: 'observations', name: 'observations_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'patient_documents', name: 'patient_documents_append_only', event: 'UPDATE', functionName: 'reject_append_only_mutation' },
  { table: 'patient_documents', name: 'patient_documents_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'encounters', name: 'encounters_signed_immutable', event: 'UPDATE', functionName: 'reject_signed_encounter_mutation' },
  { table: 'encounters', name: 'encounters_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  {
    table: 'prescriptions',
    name: 'prescriptions_signed_immutable',
    event: 'UPDATE',
    functionName: 'reject_signed_prescription_mutation',
  },
  { table: 'prescriptions', name: 'prescriptions_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'lab_orders', name: 'lab_orders_terminal_immutable', event: 'UPDATE', functionName: 'reject_terminal_lab_order_mutation' },
  { table: 'lab_orders', name: 'lab_orders_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  { table: 'lab_results', name: 'lab_results_verification_only', event: 'UPDATE', functionName: 'allow_lab_result_verification_only' },
  { table: 'lab_results', name: 'lab_results_reject_delete', event: 'DELETE', functionName: 'reject_delete' },
  ...(['encounter_notes', 'diagnoses', 'prescription_items', 'appointment_status_events', 'lab_order_events', 'access_logs', 'contraindication_checks', 'portal_messages'] as const).flatMap(
    (tableName) => [
      {
        table: tableName,
        name: `${tableName}_append_only`,
        event: 'UPDATE',
        functionName: 'reject_append_only_mutation',
      },
      { table: tableName, name: `${tableName}_reject_delete`, event: 'DELETE', functionName: 'reject_delete' },
    ],
  ),
] as const
