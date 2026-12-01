import { apiRequest } from './authApi'

export type Paginated<T> = { items: T[]; page?: number; pageSize?: number; total: number }

export type ClinicListParams = {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  sort?: 'name' | 'created' | 'status' | 'expiry'
  role?: 'tenant_owner' | 'doctor' | 'receptionist' | 'nurse' | 'accountant'
  branchId?: string
  departmentId?: string
}

export type ContactInfo = {
  contactName?: string | null
  email?: string | null
  phone?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  countryCode?: string | null
  logoUrl?: string | null
  brandColor?: string | null
}

export type WorkingHour = {
  day: string
  open: string
  close: string
  closed?: boolean
}

export type ClinicSettings = {
  profile: {
    id: string
    displayName: string
    slug: string
    status: string
    timezone: string
    currencyCode: string
    countryCode: string | null
  }
  contact: ContactInfo | null
  workingHours: WorkingHour[]
  preferences: Record<string, unknown> | null
  branding: { logoUrl: string | null; brandColor: string | null }
}

export type Branch = {
  id: string
  name: string
  code: string | null
  address: string | null
  phone: string | null
  isMain: boolean
  status: string
  createdAt: string
  updatedAt: string
}

export type BranchDetail = Branch & {
  departments: Array<{ id: string; name: string; status: string }>
  staffCount: number
}

export type Department = {
  id: string
  name: string
  description: string | null
  branchId: string | null
  branchName: string | null
  status: string
  createdAt: string
  updatedAt: string
}

export type StaffMember = {
  membershipId: string
  userId: string
  fullName: string
  email: string | null
  phone: string | null
  role: string
  branchId: string | null
  branchName: string | null
  departmentId: string | null
  departmentName: string | null
  jobTitle: string | null
  status: string
  mfaEnabled: boolean
  acceptedAt: string | null
  revokedAt: string | null
  createdAt: string
}

export type StaffDetail = StaffMember & {
  permissionOverrides: Array<{ permissionCode: string; effect: 'grant' | 'deny' }>
  doctorProfile: { id: string; displayName: string; status: string; licenseNumber: string | null } | null
}

export type Doctor = {
  id: string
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
  createdAt: string
  updatedAt: string
}

export type TenantRole = {
  id: string
  name: string
  description: string | null
  isSystem: boolean
  permissions: string[]
}

export type TenantPermission = { code: string; description: string | null }

export type TenantAudit = {
  id: string
  action: string
  entityType: string
  entityId: string | null
  reason: string | null
  actorName: string | null
  createdAt: string
}

export type UpdateSettingsInput = {
  displayName?: string
  timezone?: string
  currencyCode?: string
  countryCode?: string
  contact?: ContactInfo | null
  workingHours?: WorkingHour[]
  preferences?: Record<string, unknown> | null
  reason: string
}

export type CreateBranchInput = {
  name: string
  code: string
  address?: string
  phone?: string
  reason: string
}

export type UpdateBranchInput = Partial<Pick<CreateBranchInput, 'name' | 'code' | 'address' | 'phone'>> & {
  reason: string
}

export type CreateDepartmentInput = {
  name: string
  branchId?: string
  description?: string
  reason: string
}

export type UpdateDepartmentInput = Partial<Pick<CreateDepartmentInput, 'name' | 'branchId' | 'description'>> & {
  reason: string
}

export type CreateInvitationInput = {
  fullName: string
  email: string
  role: 'doctor' | 'receptionist' | 'nurse' | 'accountant'
  branchId?: string
  departmentId?: string
  jobTitle?: string
  reason: string
}

export type UpdateStaffInput = {
  role?: 'tenant_owner' | 'doctor' | 'receptionist' | 'nurse' | 'accountant'
  branchId?: string | null
  departmentId?: string | null
  jobTitle?: string | null
  status?: 'active' | 'suspended'
  reason: string
}

export type CreateDoctorInput = {
  displayName: string
  userId?: string
  branchId?: string
  departmentId?: string
  licenseNumber?: string
  bio?: string
  status?: 'active' | 'inactive'
  reason: string
}

export type UpdateDoctorInput = Partial<Omit<CreateDoctorInput, 'reason'>> & { reason: string }

export type PermissionOverrideInput = {
  permissionCode: string
  effect: 'grant' | 'deny'
  reason: string
}

function queryString(params: ClinicListParams = {}): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ''
}

export const clinicApi = {
  getSettings: () => apiRequest<ClinicSettings>('/tenant/settings'),
  updateSettings: (input: UpdateSettingsInput) =>
    apiRequest<ClinicSettings>('/tenant/settings', { method: 'PATCH', body: input }),

  listBranches: (params: ClinicListParams = {}) =>
    apiRequest<Paginated<Branch>>(`/tenant/branches${queryString(params)}`),
  getBranch: (id: string) => apiRequest<BranchDetail>(`/tenant/branches/${id}`),
  createBranch: (input: CreateBranchInput) =>
    apiRequest<Branch>('/tenant/branches', { method: 'POST', body: input }),
  updateBranch: (id: string, input: UpdateBranchInput) =>
    apiRequest<Branch>(`/tenant/branches/${id}`, { method: 'PATCH', body: input }),
  changeBranchStatus: (id: string, status: 'active' | 'closed', reason: string) =>
    apiRequest<Branch>(`/tenant/branches/${id}/status`, { method: 'POST', body: { status, reason } }),

  listDepartments: (params: ClinicListParams = {}) =>
    apiRequest<Paginated<Department>>(`/tenant/departments${queryString(params)}`),
  getDepartment: (id: string) => apiRequest<Department>(`/tenant/departments/${id}`),
  createDepartment: (input: CreateDepartmentInput) =>
    apiRequest<Department>('/tenant/departments', { method: 'POST', body: input }),
  updateDepartment: (id: string, input: UpdateDepartmentInput) =>
    apiRequest<Department>(`/tenant/departments/${id}`, { method: 'PATCH', body: input }),
  changeDepartmentStatus: (id: string, status: 'active' | 'closed', reason: string) =>
    apiRequest<Department>(`/tenant/departments/${id}/status`, { method: 'POST', body: { status, reason } }),

  listStaff: (params: ClinicListParams = {}) =>
    apiRequest<Paginated<StaffMember>>(`/tenant/staff${queryString(params)}`),
  getStaff: (membershipId: string) => apiRequest<StaffDetail>(`/tenant/staff/${membershipId}`),
  inviteStaff: (input: CreateInvitationInput) =>
    apiRequest<{
      status: 'ok'
      userId: string
      membershipId: string
      activationToken: string
      expiresAt: string
    }>('/tenant/staff/invitations', { method: 'POST', body: input }),
  activateStaff: (token: string, password: string) =>
    apiRequest<{ status: 'ok'; userId: string; tenantId: string }>('/tenant/staff/invitations/activate', {
      method: 'POST',
      body: { token, password },
    }),
  updateStaff: (membershipId: string, input: UpdateStaffInput) =>
    apiRequest<StaffMember>(`/tenant/staff/${membershipId}`, { method: 'PATCH', body: input }),
  changeStaffStatus: (membershipId: string, status: 'active' | 'suspended', reason: string) =>
    apiRequest<StaffMember>(`/tenant/staff/${membershipId}/status`, { method: 'POST', body: { status, reason } }),
  revokeStaff: (membershipId: string, reason: string) =>
    apiRequest<StaffMember>(`/tenant/staff/${membershipId}/revoke`, { method: 'POST', body: { reason } }),

  listRoles: () => apiRequest<TenantRole[]>('/tenant/roles'),
  listPermissions: () => apiRequest<TenantPermission[]>('/tenant/permissions'),
  setPermissionOverride: (membershipId: string, input: PermissionOverrideInput) =>
    apiRequest<{ membershipId: string; permissionCode: string; effect: 'grant' | 'deny' }>(
      `/tenant/staff/${membershipId}/permission-overrides`,
      { method: 'POST', body: input },
    ),
  removePermissionOverride: (membershipId: string, permissionCode: string, reason: string) =>
    apiRequest<{ status: 'ok' }>(
      `/tenant/staff/${membershipId}/permission-overrides/${encodeURIComponent(permissionCode)}`,
      { method: 'DELETE', body: { reason } },
    ),

  listDoctors: (params: ClinicListParams = {}) =>
    apiRequest<Paginated<Doctor>>(`/tenant/doctors${queryString(params)}`),
  getDoctor: (id: string) => apiRequest<Doctor>(`/tenant/doctors/${id}`),
  createDoctor: (input: CreateDoctorInput) =>
    apiRequest<Doctor>('/tenant/doctors', { method: 'POST', body: input }),
  updateDoctor: (id: string, input: UpdateDoctorInput) =>
    apiRequest<Doctor>(`/tenant/doctors/${id}`, { method: 'PATCH', body: input }),

  listAudit: (params: ClinicListParams = {}) =>
    apiRequest<Paginated<TenantAudit>>(`/tenant/audit${queryString(params)}`),
}
