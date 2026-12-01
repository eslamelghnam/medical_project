import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../src/auth/types'
import { billingApi } from '../src/lib/billingApi'
import { platformApi } from '../src/lib/platformApi'
import type { PlatformPlan, Tenant } from '../src/lib/platformApi'
import { PlatformOwnerDashboardPage } from '../src/pages/PlatformOwnerDashboardPage'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({
  useAuth: () => ({ me: state.me }),
}))

vi.mock('../src/lib/platformApi', () => ({
  platformApi: {
    dashboard: vi.fn(),
    listPlans: vi.fn(),
    createPlan: vi.fn(),
    updatePlan: vi.fn(),
    listTenants: vi.fn(),
    getTenant: vi.fn(),
    createTenant: vi.fn(),
    updateTenant: vi.fn(),
    changeTenantStatus: vi.fn(),
    setOwnerClinician: vi.fn(),
    provisionOwner: vi.fn(),
    activateOwner: vi.fn(),
    listSubscriptions: vi.fn(),
    tenantSubscriptionHistory: vi.fn(),
    createSubscription: vi.fn(),
    changeSubscriptionStatus: vi.fn(),
    listUsers: vi.fn(),
    getUser: vi.fn(),
    changeUserStatus: vi.fn(),
    audit: vi.fn(),
  },
}))

vi.mock('../src/lib/billingApi', () => ({
  billingApi: {
    summary: vi.fn(),
    listInvoices: vi.fn(),
    getInvoice: vi.fn(),
    createInvoice: vi.fn(),
    checkout: vi.fn(),
    expireSubscriptions: vi.fn(),
    generateRenewals: vi.fn(),
    processNotifications: vi.fn(),
    requestRefund: vi.fn(),
    revenue: vi.fn(),
  },
}))

const allPermissions = [
  'platform.tenants.view',
  'platform.tenants.manage',
  'platform.plans.view',
  'platform.plans.manage',
  'platform.subscriptions.view',
  'platform.subscriptions.manage',
  'platform.users.view',
  'platform.users.manage',
  'platform.audit.view',
  'platform.invoices.view',
  'platform.invoices.manage',
]

const tenant: Tenant = {
  id: 'tenant-1',
  name: 'عيادة synthetic',
  slug: 'synthetic-clinic',
  status: 'active',
  timezone: 'Asia/Riyadh',
  currencyCode: 'SAR',
  countryCode: 'SA',
  ownerClinician: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  subscriptionStatus: 'active',
  subscriptionExpiresAt: '2027-01-01T00:00:00.000Z',
  planName: 'الباقة الأساسية',
  branchCount: 1,
  ownerCount: 0,
  userCount: 1,
  owners: [],
}

const plan: PlatformPlan = {
  id: 'plan-1',
  code: 'basic-month',
  name: 'الباقة الأساسية',
  description: null,
  billingInterval: 'monthly',
  priceMinor: 9900,
  currencyCode: 'SAR',
  trialDays: 14,
  features: ['patient-records'],
  limits: { doctors: 2 },
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
}

const ownerInvoice = {
  id: 'invoice-1',
  invoiceNo: 'INV-202611-0001',
  tenantId: 'tenant-1',
  tenantName: 'عيادة synthetic',
  subscriptionId: 'subscription-1',
  planId: 'plan-1',
  planName: 'الباقة الأساسية',
  status: 'paid' as const,
  currencyCode: 'EGP',
  amountMinor: 99000,
  refundedMinor: 0,
  attemptCount: 1,
  periodStart: '2026-11-01T00:00:00.000Z',
  periodEnd: '2026-12-01T00:00:00.000Z',
  issuedAt: '2026-11-01T00:00:00.000Z',
  dueAt: null,
  paidAt: '2026-11-02T00:00:00.000Z',
  cancelledAt: null,
  cancellationReason: null,
  providerCode: 'internal',
  providerPaymentRef: null,
  notes: null,
  createdAt: '2026-11-01T00:00:00.000Z',
}

function meWith(permissions: string[]): Me {
  return {
    scope: 'platform',
    user: { id: 'owner-1', fullName: 'مالك المنصة' },
    memberships: [],
    activeTenantId: null,
    mfa: { enabled: true, verifiedInSession: true, enrollmentRequired: false },
    permissions: { platformPermissions: permissions, tenantPermissions: [] },
  }
}

function renderPage(section?: string) {
  return render(<PlatformOwnerDashboardPage navigate={vi.fn()} section={section} />)
}

describe('PlatformOwnerDashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.me = meWith(allPermissions)
    vi.mocked(platformApi.dashboard).mockResolvedValue({
      status: 'ok',
      metrics: {
        totalClinics: 3,
        activeClinics: 2,
        suspendedClinics: 1,
        trialClinics: 1,
        activeSubscriptions: 2,
        expiredSubscriptions: 1,
        newClinicsLast30Days: 1,
      },
    })
    vi.mocked(platformApi.listTenants).mockResolvedValue({ items: [tenant], total: 1 })
    vi.mocked(platformApi.listPlans).mockResolvedValue({ items: [plan], total: 1 })
    vi.mocked(platformApi.listSubscriptions).mockResolvedValue({ items: [], total: 0 })
    vi.mocked(platformApi.listUsers).mockResolvedValue({ items: [], total: 0 })
    vi.mocked(platformApi.audit).mockResolvedValue({ items: [], total: 0 })
    vi.mocked(billingApi.summary).mockResolvedValue({
      scope: 'platform',
      subscription: null,
      invoiceCounts: { open: 1, paid: 3, failed: 0, refunded: 0 },
      providerConfigured: false,
      providerCode: 'none',
    })
    vi.mocked(billingApi.listInvoices).mockResolvedValue({
      items: [ownerInvoice],
      total: 1,
      page: 1,
      pageSize: 10,
    })
    vi.mocked(billingApi.revenue).mockResolvedValue([
      {
        currencyCode: 'EGP',
        grossMinor: 99000,
        refundedMinor: 0,
        netMinor: 99000,
        paidInvoiceCount: 1,
        refundCount: 0,
      },
    ])
    vi.mocked(billingApi.expireSubscriptions).mockResolvedValue({ expired: 0 })
    vi.mocked(billingApi.generateRenewals).mockResolvedValue({ scanned: 2, created: 1 })
    vi.mocked(billingApi.processNotifications).mockResolvedValue({ scanned: 1, delivered: 0, unavailable: true })
    vi.mocked(billingApi.createInvoice).mockResolvedValue({ invoice: ownerInvoice, attempts: [], refunds: [] })
    vi.mocked(billingApi.requestRefund).mockResolvedValue({ status: 'requested' })
    vi.mocked(platformApi.getTenant).mockResolvedValue(tenant)
    vi.mocked(platformApi.setOwnerClinician).mockResolvedValue({ ...tenant, ownerClinician: true })
    vi.mocked(platformApi.tenantSubscriptionHistory).mockResolvedValue({ items: [] })
    vi.mocked(platformApi.createTenant).mockResolvedValue(tenant)
    vi.mocked(platformApi.provisionOwner).mockResolvedValue({
      status: 'ok',
      userId: 'owner-2',
      tenantId: tenant.id,
      activationToken: 'one-time-activation-token-123456',
      expiresAt: '2026-02-01T00:00:00.000Z',
    })
  })

  it('shows a loading state then database-derived metrics', async () => {
    let resolveDashboard!: (value: Awaited<ReturnType<typeof platformApi.dashboard>>) => void
    vi.mocked(platformApi.dashboard).mockReturnValueOnce(new Promise((resolve) => { resolveDashboard = resolve }))

    renderPage()

    expect(screen.getAllByText(/جارٍ تحميل البيانات من الخادم/).length).toBeGreaterThan(0)
    await act(async () => {
      resolveDashboard({
        status: 'ok',
        metrics: {
          totalClinics: 7,
          activeClinics: 2,
          suspendedClinics: 1,
          trialClinics: 1,
          activeSubscriptions: 2,
          expiredSubscriptions: 1,
          newClinicsLast30Days: 1,
        },
      })
    })
    expect(await screen.findByText('7')).toBeInTheDocument()
  })

  it('shows a clear error state when the API fails', async () => {
    vi.mocked(platformApi.dashboard).mockRejectedValueOnce(new Error('تعذر الوصول إلى الخادم.'))

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('تعذر الوصول إلى الخادم.')
  })

  it('shows an empty state for an empty tenant list', async () => {
    vi.mocked(platformApi.listTenants).mockResolvedValueOnce({ items: [], total: 0 })

    renderPage('clinics')

    expect(await screen.findByText('لا توجد عيادات مطابقة للبحث.')).toBeInTheDocument()
  })

  it('hides management actions when the authenticated admin lacks manage permission', async () => {
    state.me = meWith(['platform.tenants.view'])

    renderPage('clinics')

    expect(screen.queryByRole('button', { name: /عيادة جديدة/ })).not.toBeInTheDocument()
    expect(await screen.findByText('عيادة synthetic')).toBeInTheDocument()
  })

  it('blocks an invalid tenant form before calling the API', async () => {
    renderPage('clinics')

    fireEvent.click(screen.getByRole('button', { name: /عيادة جديدة/ }))
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد' }))

    expect(await screen.findByText('سبب العملية مطلوب (8 أحرف على الأقل).')).toBeInTheDocument()
    expect(platformApi.createTenant).not.toHaveBeenCalled()
  })

  it('creates a tenant with an audited reason after valid input', async () => {
    renderPage('clinics')
    await screen.findByText('عيادة synthetic')

    fireEvent.click(screen.getByRole('button', { name: /عيادة جديدة/ }))
    fireEvent.change(screen.getByLabelText('اسم العيادة'), { target: { value: 'عيادة جديدة' } })
    fireEvent.change(screen.getByLabelText('رابط العيادة (slug)'), { target: { value: 'new-clinic' } })
    fireEvent.change(screen.getByLabelText('الباقة الابتدائية'), { target: { value: 'plan-1' } })
    fireEvent.change(screen.getByLabelText('سبب العملية (يُسجّل في سجل العمليات)'), {
      target: { value: 'Synthetic approved creation' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد' }))

    await waitFor(() => expect(platformApi.createTenant).toHaveBeenCalledTimes(1))
    expect(platformApi.createTenant).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'new-clinic', reason: 'Synthetic approved creation' }),
    )
  })

  it('offers a post-creation owner-clinician action with reason and server audit', async () => {
    renderPage('clinics')
    await screen.findByText('عيادة synthetic')

    fireEvent.click(screen.getByRole('button', { name: 'صلاحية الطبيب للمالك في عيادة synthetic' }))
    const dialog = screen.getByRole('dialog', { name: 'تفعيل صلاحيات الطبيب للمالك' })
    fireEvent.change(within(dialog).getByLabelText('حالة صلاحية الطبيب للمالك'), { target: { value: 'true' } })
    fireEvent.change(within(dialog).getByLabelText(/سبب العملية/), {
      target: { value: 'Synthetic post-creation enablement' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأكيد' }))

    await waitFor(() =>
      expect(platformApi.setOwnerClinician).toHaveBeenCalledWith(
        'tenant-1',
        true,
        'Synthetic post-creation enablement',
      ),
    )
  })

  it('shows the owner activation token once and allows dismissing it', async () => {
    renderPage('users')

    fireEvent.click(screen.getByRole('button', { name: /مالك عيادة جديد/ }))
    fireEvent.change(screen.getByLabelText('اسم مالك العيادة'), { target: { value: 'مالك جديد' } })
    fireEvent.change(screen.getByLabelText('البريد الإلكتروني'), { target: { value: 'owner@synthetic.example' } })
    fireEvent.change(screen.getByLabelText('سبب العملية (يُسجّل في سجل العمليات)'), {
      target: { value: 'Synthetic owner provisioning' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد' }))

    const token = await screen.findByText('one-time-activation-token-123456')
    expect(token).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'أخفي الرمز' }))
    expect(screen.queryByText('one-time-activation-token-123456')).not.toBeInTheDocument()
  })

  it('shows provider-neutral owner billing and runs honest outbox inspection', async () => {
    renderPage('payments')

    await waitFor(() => expect(screen.getAllByText('INV-202611-0001')[0]).toBeInTheDocument())
    expect(screen.getByText(/لم يتم اختيار مزوّد دفع بعد/)).toBeInTheDocument()
    expect(screen.getAllByText(/990\.00/)[0]).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'تسجيل الاسترداد' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'فحص الإشعارات المعلّقة' }))

    await waitFor(() => expect(billingApi.processNotifications).toHaveBeenCalledTimes(1))
    expect(
      screen.getByText(/لم يتم تسليم أي إشعار لعدم تهيئة قناة الإرسال/),
    ).toBeInTheDocument()
    expect(billingApi.requestRefund).not.toHaveBeenCalled()
  })
})
