import { z } from 'zod'

const uuid = z.string().uuid()
const reason = z.string().trim().min(8, 'A reason is required').max(500)
const shortCode = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,79}$/, 'Code must use letters, numbers, hyphens, or underscores')

const tenantRole = z.enum(['tenant_owner', 'doctor', 'receptionist', 'nurse', 'accountant'])
const branchStatus = z.enum(['active', 'closed'])
const departmentStatus = z.enum(['active', 'closed'])
const membershipStatus = z.enum(['active', 'suspended'])
const doctorStatus = z.enum(['active', 'inactive'])

export const tenantListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(120).optional(),
  status: z.string().max(32).optional(),
  role: tenantRole.optional(),
  branchId: uuid.optional(),
  departmentId: uuid.optional(),
  sort: z.enum(['name', 'created', 'status']).optional(),
})

export const idParamSchema = z.strictObject({ id: uuid })
export const branchParamSchema = z.strictObject({ branchId: uuid })
export const staffParamSchema = z.strictObject({ membershipId: uuid })
export const permissionOverrideParamSchema = z.strictObject({
  membershipId: uuid,
  permissionCode: z.string().regex(/^tenant\.[a-z0-9_.]+$/, 'Tenant permission code is required'),
})

const contactSchema = z.strictObject({
  contactName: z.string().trim().min(2).max(160).nullable().optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  addressLine1: z.string().trim().max(200).nullable().optional(),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  region: z.string().trim().max(120).nullable().optional(),
  postalCode: z.string().trim().max(20).nullable().optional(),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  logoUrl: z.string().trim().url().max(500).nullable().optional(),
  website: z.string().trim().url().max(500).nullable().optional(),
  brandColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
})

const workingHourSchema = z.strictObject({
  day: z.enum(['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday']),
  open: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  close: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  closed: z.boolean().default(false),
})

const preferencesSchema = z.strictObject({
  slotMinutes: z.number().int().min(5).max(240).optional(),
  bookingWindowDays: z.number().int().min(1).max(365).optional(),
  cancellationHours: z.number().int().min(0).max(720).optional(),
  reminderHours: z.number().int().min(0).max(168).optional(),
  defaultLocale: z.enum(['ar', 'en']).optional(),
  notes: z.string().trim().max(1000).optional(),
})

// Blank UI fields are omitted by the client and therefore preserve stored
// values. An explicit null clears; [] means no working hours; {} means no
// preferences. A reason-only body is a valid audited no-op.
export const updateSettingsBodySchema = z.strictObject({
  displayName: z.string().trim().min(2).max(200).optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/).optional(),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  contact: contactSchema.nullable().optional(),
  workingHours: z.array(workingHourSchema).min(0).max(7).optional(),
  preferences: preferencesSchema.nullable().optional(),
  reason,
})

export const createBranchBodySchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  code: shortCode,
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(20).optional(),
  reason,
})

export const updateBranchBodySchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120).optional(),
    code: shortCode.optional(),
    address: z.string().trim().max(300).nullable().optional(),
    phone: z.string().trim().max(20).nullable().optional(),
    reason,
  })
  .refine(
    (value) => Boolean(value.name || value.code || value.address !== undefined || value.phone !== undefined),
    'At least one editable branch field is required',
  )

export const changeBranchStatusBodySchema = z.strictObject({ status: branchStatus, reason })
export const assignBodySchema = z.strictObject({ id: uuid, reason })

export const createDepartmentBodySchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  branchId: uuid.optional(),
  description: z.string().trim().max(500).optional(),
  reason,
})

export const updateDepartmentBodySchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120).optional(),
    branchId: uuid.nullable().optional(),
    description: z.string().trim().max(500).nullable().optional(),
    reason,
  })
  .refine(
    (value) => Boolean(value.name || value.branchId !== undefined || value.description !== undefined),
    'At least one editable department field is required',
  )

export const changeDepartmentStatusBodySchema = z.strictObject({ status: departmentStatus, reason })

export const createInvitationBodySchema = z.strictObject({
  fullName: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().regex(/^\+[1-9][0-9]{7,14}$/).optional(),
  role: tenantRole,
  branchId: uuid.optional(),
  departmentId: uuid.optional(),
  jobTitle: z.string().trim().max(120).optional(),
  reason,
})

export const activateStaffBodySchema = z.strictObject({
  token: z.string().trim().min(20).max(128),
  password: z.string().min(12).max(128),
})

export const updateStaffBodySchema = z
  .strictObject({
    role: tenantRole.optional(),
    branchId: uuid.nullable().optional(),
    departmentId: uuid.nullable().optional(),
    jobTitle: z.string().trim().max(120).nullable().optional(),
    status: membershipStatus.optional(),
    reason,
  })
  .refine(
    (value) =>
      Boolean(value.role || value.branchId !== undefined || value.departmentId !== undefined ||
        value.jobTitle !== undefined || value.status),
    'At least one editable staff field is required',
  )

export const changeStaffStatusBodySchema = z.strictObject({ status: membershipStatus, reason })
export const revokeStaffBodySchema = z.strictObject({ reason })

export const permissionOverrideBodySchema = z.strictObject({
  permissionCode: z.string().regex(/^tenant\.[a-z0-9_.]+$/, 'Tenant permission code is required'),
  effect: z.enum(['grant', 'deny']),
  reason,
})

export const removePermissionOverrideBodySchema = z.strictObject({ reason })

export const createDoctorBodySchema = z.strictObject({
  displayName: z.string().trim().min(2).max(160),
  userId: uuid.optional(),
  branchId: uuid.optional(),
  departmentId: uuid.optional(),
  licenseNumber: z.string().trim().min(3).max(80).optional(),
  bio: z.string().trim().max(2000).optional(),
  status: doctorStatus.default('active'),
  reason,
})

export const updateDoctorBodySchema = z
  .strictObject({
    displayName: z.string().trim().min(2).max(160).optional(),
    userId: uuid.nullable().optional(),
    branchId: uuid.nullable().optional(),
    departmentId: uuid.nullable().optional(),
    licenseNumber: z.string().trim().min(3).max(80).nullable().optional(),
    bio: z.string().trim().max(2000).nullable().optional(),
    status: doctorStatus.optional(),
    reason,
  })
  .refine(
    (value) =>
      Boolean(value.displayName || value.userId !== undefined || value.branchId !== undefined ||
        value.departmentId !== undefined || value.licenseNumber !== undefined || value.bio !== undefined || value.status),
    'At least one editable doctor field is required',
  )

export type TenantListQuery = z.infer<typeof tenantListQuerySchema>
export type UpdateSettingsInput = z.infer<typeof updateSettingsBodySchema>
export type CreateBranchInput = z.infer<typeof createBranchBodySchema>
export type UpdateBranchInput = z.infer<typeof updateBranchBodySchema>
export type ChangeBranchStatusInput = z.infer<typeof changeBranchStatusBodySchema>
export type AssignInput = z.infer<typeof assignBodySchema>
export type CreateDepartmentInput = z.infer<typeof createDepartmentBodySchema>
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentBodySchema>
export type ChangeDepartmentStatusInput = z.infer<typeof changeDepartmentStatusBodySchema>
export type CreateInvitationInput = z.infer<typeof createInvitationBodySchema>
export type ActivateStaffInput = z.infer<typeof activateStaffBodySchema>
export type UpdateStaffInput = z.infer<typeof updateStaffBodySchema>
export type ChangeStaffStatusInput = z.infer<typeof changeStaffStatusBodySchema>
export type RevokeStaffInput = z.infer<typeof revokeStaffBodySchema>
export type PermissionOverrideInput = z.infer<typeof permissionOverrideBodySchema>
export type RemovePermissionOverrideInput = z.infer<typeof removePermissionOverrideBodySchema>
export type CreateDoctorInput = z.infer<typeof createDoctorBodySchema>
export type UpdateDoctorInput = z.infer<typeof updateDoctorBodySchema>
