import { apiRequest } from './authApi'

export type Paginated<T> = { items: T[]; total: number }
export type ListParams = {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  sort?: 'name' | 'created' | 'status' | 'expiry'
  scope?: 'all' | 'platform' | 'tenant'
  tenantId?: string
}

export type PlatformPlan = {
  id: string
  code: string
  name: string
  description: string | null
  billingInterval: 'monthly' | 'yearly'
  priceMinor: number
  currencyCode: string
  trialDays: number
  features: string[]
  limits: Record<string, number>
  status: 'active' | 'archived'
  createdAt: string
}

export type TenantOwner = {
  id: string
  fullName: string
  email: string | null
  membershipStatus: string
  mfaEnabled: boolean
}

export type Tenant = {
  id: string
  name: string
  slug: string
  status: string
  timezone: string
  currencyCode: string
  countryCode: string | null
  ownerClinician: boolean
  createdAt: string
  updatedAt: string
  subscriptionStatus: string | null
  subscriptionExpiresAt: string | null
  planName: string | null
  branchCount: number
  ownerCount: number
  userCount: number
  owners: TenantOwner[]
}

export type Subscription = {
  id: string
  tenantId: string
  planId: string
  planName: string | null
  status: string
  storedStatus: string
  startsAt: string
  expiresAt: string
  reason: string | null
  createdAt: string
}

export type SubscriptionHistoryItem = {
  id: string
  subscriptionId: string | null
  action: string
  fromStatus: string | null
  toStatus: string | null
  reason: string
  createdAt: string
}

export type PlatformUser = {
  id: string
  fullName: string
  email: string | null
  phone: string | null
  status: string
  scope: string
  roleName: string | null
  tenantCount: number
  mfaEnabled: boolean
  createdAt: string
  memberships?: Array<{
    tenantId: string
    tenantName: string
    roleName: string
    status: string
  }>
}

export type AuditEntry = {
  id: string
  action: string
  targetType: string
  targetId: string | null
  actorName: string
  reason: string | null
  createdAt: string
}

export type PlatformDashboard = {
  status: 'ok'
  metrics: {
    totalClinics: number
    activeClinics: number
    suspendedClinics: number
    trialClinics: number
    activeSubscriptions: number
    expiredSubscriptions: number
    newClinicsLast30Days: number
  }
}

export type CreatePlanInput = {
  code: string
  name: string
  description?: string
  billingInterval: 'monthly' | 'yearly'
  priceMinor: number
  currencyCode: string
  trialDays: number
  features: string[]
  limits: Record<string, number>
}

export type UpdatePlanInput = Partial<Omit<CreatePlanInput, 'code'>> & { status?: 'active' | 'archived' }

export type CreateTenantInput = {
  displayName: string
  slug: string
  timezone: string
  currencyCode: string
  countryCode?: string
  planId: string
  ownerClinician?: boolean
  reason: string
}

export type UpdateTenantInput = {
  displayName?: string
  timezone?: string
  currencyCode?: string
  countryCode?: string
  reason: string
}

export type ProvisionOwnerInput = {
  tenantId: string
  fullName: string
  email: string
  reason: string
}

export type CreateSubscriptionInput = {
  planId: string
  status: 'trial' | 'active'
  startsAt?: string
  expiresAt?: string
  reason: string
}

function queryString(params: ListParams = {}): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ''
}

export const platformApi = {
  dashboard: () => apiRequest<PlatformDashboard>('/platform/dashboard'),

  listPlans: (params: ListParams = {}) => apiRequest<Paginated<PlatformPlan>>(`/platform/plans${queryString(params)}`),
  createPlan: (input: CreatePlanInput) =>
    apiRequest<PlatformPlan>('/platform/plans', { method: 'POST', body: input }),
  updatePlan: (planId: string, input: UpdatePlanInput) =>
    apiRequest<PlatformPlan>(`/platform/plans/${planId}`, { method: 'PATCH', body: input }),

  listTenants: (params: ListParams = {}) =>
    apiRequest<Paginated<Tenant>>(`/platform/tenants${queryString(params)}`),
  getTenant: (tenantId: string) => apiRequest<Tenant>(`/platform/tenants/${tenantId}`),
  createTenant: (input: CreateTenantInput) =>
    apiRequest<Tenant>('/platform/tenants', { method: 'POST', body: input }),
  updateTenant: (tenantId: string, input: UpdateTenantInput) =>
    apiRequest<Tenant>(`/platform/tenants/${tenantId}`, { method: 'PATCH', body: input }),
  changeTenantStatus: (tenantId: string, status: 'active' | 'suspended', reason: string) =>
    apiRequest<Tenant>(`/platform/tenants/${tenantId}/status`, { method: 'POST', body: { status, reason } }),
  setOwnerClinician: (tenantId: string, enabled: boolean, reason: string) =>
    apiRequest<Tenant>(`/platform/tenants/${tenantId}/owner-clinician`, {
      method: 'POST',
      body: { enabled, reason },
    }),

  provisionOwner: (input: ProvisionOwnerInput) =>
    apiRequest<{
      status: 'ok'
      userId: string
      tenantId: string
      activationToken: string
      expiresAt: string
    }>('/platform/owners', { method: 'POST', body: input }),
  activateOwner: (token: string, password: string) =>
    apiRequest<{ status: 'ok'; userId: string; tenantId: string }>('/platform/owners/activate', {
      method: 'POST',
      body: { token, password },
    }),

  listSubscriptions: (params: ListParams = {}) =>
    apiRequest<Paginated<Subscription>>(`/platform/subscriptions${queryString(params)}`),
  listTenantSubscriptions: (tenantId: string, params: ListParams = {}) =>
    apiRequest<Paginated<Subscription>>(`/platform/tenants/${tenantId}/subscriptions${queryString(params)}`),
  tenantSubscriptionHistory: (tenantId: string) =>
    apiRequest<{ items: SubscriptionHistoryItem[] }>(`/platform/tenants/${tenantId}/subscriptions/history`),
  createSubscription: (tenantId: string, input: CreateSubscriptionInput) =>
    apiRequest<Subscription>(`/platform/tenants/${tenantId}/subscriptions`, { method: 'POST', body: input }),
  changeSubscriptionStatus: (subscriptionId: string, status: string, reason: string) =>
    apiRequest<Subscription>(`/platform/subscriptions/${subscriptionId}/status`, {
      method: 'POST',
      body: { status, reason },
    }),

  listUsers: (params: ListParams = {}) => apiRequest<Paginated<PlatformUser>>(`/platform/users${queryString(params)}`),
  getUser: (userId: string) => apiRequest<PlatformUser>(`/platform/users/${userId}`),
  changeUserStatus: (userId: string, status: 'active' | 'suspended', reason: string) =>
    apiRequest<PlatformUser>(`/platform/users/${userId}/status`, { method: 'POST', body: { status, reason } }),

  audit: (params: ListParams = {}) => apiRequest<Paginated<AuditEntry>>(`/platform/audit${queryString(params)}`),
}
