import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../src/auth/types'
import { ApiError } from '../src/lib/authApi'
import { billingApi } from '../src/lib/billingApi'
import { clinicApi, type ClinicSettings } from '../src/lib/clinicApi'
import { ClinicSettingsPage } from '../src/pages/ClinicSettingsPage'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({
  useAuth: () => ({ me: state.me }),
}))

vi.mock('../src/lib/clinicApi', () => ({
  clinicApi: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    listBranches: vi.fn(),
    getBranch: vi.fn(),
    createBranch: vi.fn(),
    updateBranch: vi.fn(),
    changeBranchStatus: vi.fn(),
    listDepartments: vi.fn(),
    getDepartment: vi.fn(),
    createDepartment: vi.fn(),
    updateDepartment: vi.fn(),
    changeDepartmentStatus: vi.fn(),
    listStaff: vi.fn(),
    getStaff: vi.fn(),
    inviteStaff: vi.fn(),
    activateStaff: vi.fn(),
    updateStaff: vi.fn(),
    changeStaffStatus: vi.fn(),
    revokeStaff: vi.fn(),
    listRoles: vi.fn(),
    listPermissions: vi.fn(),
    setPermissionOverride: vi.fn(),
    removePermissionOverride: vi.fn(),
    listDoctors: vi.fn(),
    getDoctor: vi.fn(),
    createDoctor: vi.fn(),
    updateDoctor: vi.fn(),
    listAudit: vi.fn(),
  },
}))

vi.mock('../src/lib/billingApi', () => ({
  billingApi: {
    summary: vi.fn(),
    listInvoices: vi.fn(),
    checkout: vi.fn(),
    createInvoice: vi.fn(),
    expireSubscriptions: vi.fn(),
    generateRenewals: vi.fn(),
    processNotifications: vi.fn(),
    requestRefund: vi.fn(),
    revenue: vi.fn(),
    getInvoice: vi.fn(),
  },
}))

const allTenantPermissions = [
  'tenant.settings.view',
  'tenant.settings.manage',
  'tenant.staff.view',
  'tenant.staff.manage',
  'tenant.doctors.view',
  'tenant.doctors.manage',
  'tenant.audit.view',
]

const settings: ClinicSettings = {
  profile: {
    id: 'tenant-1',
    displayName: 'عيادة synthetic الحقيقية',
    slug: 'synthetic-real-clinic',
    status: 'trial',
    timezone: 'Asia/Riyadh',
    currencyCode: 'SAR',
    countryCode: 'SA',
  },
  contact: {
    email: 'real@synthetic.example',
    phone: '+966500000111',
    city: 'الرياض',
    addressLine1: 'شارع synthetic',
    logoUrl: null,
    brandColor: '#123456',
  },
  workingHours: [{ day: 'sunday', open: '09:00', close: '17:00', closed: false }],
  preferences: { slotMinutes: 20 },
  branding: { logoUrl: null, brandColor: '#123456' },
}

const branches = [
  {
    id: 'branch-main',
    name: 'الفرع الرئيسي synthetic',
    code: 'MAIN',
    address: null,
    phone: null,
    isMain: true,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'branch-two',
    name: 'فرع synthetic الثاني',
    code: 'SYN-2',
    address: null,
    phone: null,
    isMain: false,
    status: 'active',
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
]

const departments = [
  {
    id: 'department-1',
    name: 'قسم synthetic',
    description: null,
    branchId: 'branch-main',
    branchName: 'الفرع الرئيسي synthetic',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const staff = [
  {
    membershipId: 'membership-1',
    userId: 'user-1',
    fullName: 'مالك synthetic الحقيقي',
    email: 'owner@synthetic.example',
    phone: null,
    role: 'tenant_owner',
    branchId: 'branch-main',
    branchName: 'الفرع الرئيسي synthetic',
    departmentId: null,
    departmentName: null,
    jobTitle: null,
    status: 'active',
    mfaEnabled: true,
    acceptedAt: '2026-01-01T00:00:00.000Z',
    revokedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
]

const doctors = [
  {
    id: 'doctor-1',
    userId: null,
    userName: null,
    branchId: 'branch-main',
    branchName: 'الفرع الرئيسي synthetic',
    departmentId: 'department-1',
    departmentName: 'قسم synthetic',
    licenseNumber: 'SYN-1001',
    displayName: 'د. synthetic الحقيقي',
    bio: null,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const roles = [
  { id: 'role-1', name: 'tenant_owner', description: null, isSystem: true, permissions: ['tenant.staff.manage'] },
]

const permissions = [{ code: 'tenant.staff.manage', description: 'Manage staff' }]

const audit = [
  {
    id: 'audit-1',
    action: 'branch_created',
    entityType: 'branch',
    entityId: 'branch-two',
    reason: 'Synthetic branch creation',
    actorName: 'مالك synthetic الحقيقي',
    createdAt: '2026-01-02T00:00:00.000Z',
  },
]

function meWith(permissionsList: string[]): Me {
  return {
    scope: 'tenant_staff',
    user: { id: 'user-1', fullName: 'مالك synthetic الحقيقي' },
    memberships: [{ tenantId: 'tenant-1', roleName: 'tenant_owner', branchId: null }],
    activeTenantId: 'tenant-1',
    mfa: { enabled: true, verifiedInSession: true, enrollmentRequired: false },
    permissions: { platformPermissions: [], tenantPermissions: permissionsList },
  }
}

function setHash(section: string) {
  window.location.hash = `#/settings?section=${section}`
}

function setDefaults() {
  vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
  vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: branches.length })
  vi.mocked(clinicApi.listDepartments).mockResolvedValue({ items: departments, total: departments.length })
  vi.mocked(clinicApi.listStaff).mockResolvedValue({ items: staff, total: staff.length })
  vi.mocked(clinicApi.listDoctors).mockResolvedValue({ items: doctors, total: doctors.length })
  vi.mocked(clinicApi.listRoles).mockResolvedValue(roles)
  vi.mocked(clinicApi.listPermissions).mockResolvedValue(permissions)
  vi.mocked(clinicApi.listAudit).mockResolvedValue({ items: audit, total: audit.length })
  vi.mocked(billingApi.summary).mockResolvedValue({
    scope: 'tenant',
    subscription: {
      id: 'subscription-1',
      planId: 'plan-1',
      planCode: 'solo',
      planName: 'باقة العيادة الفردية',
      status: 'active',
      startsAt: '2026-11-01T00:00:00.000Z',
      expiresAt: '2026-12-01T00:00:00.000Z',
      priceMinor: 99000,
      currencyCode: 'EGP',
      billingInterval: 'monthly',
    },
    invoiceCounts: { open: 1, paid: 2, failed: 0, refunded: 0 },
    providerConfigured: false,
    providerCode: 'none',
  })
  vi.mocked(billingApi.listInvoices).mockResolvedValue({
    items: [
      {
        id: 'invoice-1',
        invoiceNo: 'INV-202611-0001',
        tenantId: 'tenant-1',
        tenantName: 'عيادة synthetic الحقيقية',
        subscriptionId: 'subscription-1',
        planId: 'plan-1',
        planName: 'باقة العيادة الفردية',
        status: 'open',
        currencyCode: 'EGP',
        amountMinor: 99000,
        refundedMinor: 0,
        attemptCount: 0,
        periodStart: '2026-11-01T00:00:00.000Z',
        periodEnd: '2026-12-01T00:00:00.000Z',
        issuedAt: '2026-11-01T00:00:00.000Z',
        dueAt: '2026-11-08T00:00:00.000Z',
        paidAt: null,
        cancelledAt: null,
        cancellationReason: null,
        providerCode: null,
        providerPaymentRef: null,
        notes: null,
        createdAt: '2026-11-01T00:00:00.000Z',
      },
    ],
    total: 1,
    page: 1,
    pageSize: 10,
  })
  vi.mocked(billingApi.checkout).mockRejectedValue(
    new ApiError({ status: 503, code: 'PAYMENT_PROVIDER_NOT_CONFIGURED', message: 'مزوّد الدفع غير مهيأ.' }),
  )
  vi.mocked(clinicApi.getStaff).mockResolvedValue({
    ...staff[0]!,
    permissionOverrides: [],
    doctorProfile: null,
  })
  vi.mocked(clinicApi.updateSettings).mockResolvedValue(settings)
  vi.mocked(clinicApi.createDoctor).mockResolvedValue(doctors[0]!)
  vi.mocked(clinicApi.changeBranchStatus).mockResolvedValue(branches[1]!)
  vi.mocked(clinicApi.inviteStaff).mockResolvedValue({
    status: 'ok',
    userId: 'user-2',
    membershipId: 'membership-2',
    activationToken: 'phase5-one-time-token-abcdef',
    expiresAt: '2026-12-01T00:00:00.000Z',
  })
}

function renderPage() {
  return render(<ClinicSettingsPage navigate={vi.fn()} />)
}

describe('ClinicSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setHash('overview')
    state.me = meWith(allTenantPermissions)
    setDefaults()
  })

  it('shows a loading state then database-derived clinic data instead of demo values', async () => {
    renderPage()
    expect(screen.getByText(/جارٍ تحميل البيانات من الخادم/)).toBeInTheDocument()

    await waitFor(() => expect(screen.getAllByText('عيادة synthetic الحقيقية')[0]).toBeInTheDocument())
    expect(screen.getAllByText('الفرع الرئيسي synthetic')[0]).toBeInTheDocument()
    expect(screen.getAllByText('د. synthetic الحقيقي')[0]).toBeInTheDocument()
    expect(screen.queryByText('مجمع النخبة الطبي')).not.toBeInTheDocument()
    expect(screen.queryByText('#CL-402')).not.toBeInTheDocument()
    expect(screen.queryByText('د. أحمد المنصور')).not.toBeInTheDocument()
  })

  it('validates settings fields before saving and reports server success', async () => {
    setHash('settings')
    renderPage()
    await waitFor(() => expect(screen.getByLabelText('سبب التعديل')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'حفظ البيانات' }))
    expect(screen.getAllByText(/يجب إدخال سبب واضح/)[0]).toBeInTheDocument()
    expect(clinicApi.updateSettings).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('سبب التعديل'), { target: { value: 'Synthetic approved update' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ البيانات' }))

    await waitFor(() => expect(clinicApi.updateSettings).toHaveBeenCalledTimes(1))
    expect(clinicApi.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ reason: 'Synthetic approved update' }))
    await waitFor(() => expect(screen.getAllByText('تم حفظ إعدادات العيادة.')[0]).toBeInTheDocument())
  })

  it('rejects invalid working-hours JSON before calling the API', async () => {
    setHash('settings')
    renderPage()
    await waitFor(() => expect(screen.getByLabelText('ساعات العمل (JSON)')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('ساعات العمل (JSON)'), { target: { value: '{invalid' } })
    fireEvent.change(screen.getByLabelText('سبب التعديل'), { target: { value: 'Synthetic approved update' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ البيانات' }))

    expect(screen.getAllByText(/صيغة ساعات العمل أو التفضيلات غير صالحة/)[0]).toBeInTheDocument()
    expect(clinicApi.updateSettings).not.toHaveBeenCalled()
  })

  it('omits blank settings fields so the server preserves previous values', async () => {
    setHash('settings')
    renderPage()
    await waitFor(() => expect(screen.getByLabelText('البريد الرسمي')).toHaveValue('real@synthetic.example'))

    for (const label of ['اسم العيادة', 'البريد الرسمي', 'الهاتف', 'المدينة', 'العنوان', 'لون العلامة']) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: '' } })
    }
    fireEvent.change(screen.getByLabelText('سبب التعديل'), { target: { value: 'Synthetic blank fields preserved' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ البيانات' }))

    await waitFor(() => expect(clinicApi.updateSettings).toHaveBeenCalledTimes(1))
    const payload = vi.mocked(clinicApi.updateSettings).mock.calls[0]![0]
    expect(payload).not.toHaveProperty('displayName')
    expect(payload).not.toHaveProperty('contact')
    expect(payload.workingHours).toEqual(settings.workingHours)
    expect(payload.preferences).toEqual(settings.preferences)
  })

  it('allows linking an optional doctor profile to an active staff user', async () => {
    setHash('doctors')
    renderPage()
    await waitFor(() => expect(screen.getByLabelText('ربط المستخدم (اختياري)')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('اسم الطبيب'), { target: { value: 'د. synthetic جديد' } })
    fireEvent.change(screen.getByLabelText('ربط المستخدم (اختياري)'), { target: { value: 'user-1' } })
    fireEvent.change(screen.getByLabelText('السبب'), { target: { value: 'Synthetic doctor user link' } })
    fireEvent.click(screen.getByRole('button', { name: 'إضافة الطبيب' }))

    await waitFor(() => expect(clinicApi.createDoctor).toHaveBeenCalledTimes(1))
    expect(clinicApi.createDoctor).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'د. synthetic جديد', userId: 'user-1' }),
    )
  })

  it('reveals a one-time activation token after inviting staff without storing it', async () => {
    setHash('staff')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    renderPage()
    await waitFor(() => expect(screen.getByLabelText('الاسم الكامل')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('الاسم الكامل'), { target: { value: 'Synthetic Nurse' } })
    fireEvent.change(screen.getByLabelText('البريد الإلكتروني'), { target: { value: 'nurse@synthetic.example' } })
    fireEvent.change(screen.getByLabelText('السبب'), { target: { value: 'Synthetic approved invitation' } })
    fireEvent.click(screen.getByRole('button', { name: 'إرسال الدعوة' }))

    await waitFor(() => expect(clinicApi.inviteStaff).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('phase5-one-time-token-abcdef'))
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })

  it('hides staff management controls when the tenant permission is missing', async () => {
    state.me = meWith(['tenant.staff.view'])
    setHash('staff')
    renderPage()
    await waitFor(() => expect(screen.getAllByText('مالك synthetic الحقيقي')[0]).toBeInTheDocument())

    expect(screen.queryByText('دعوة موظف جديد')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'إرسال الدعوة' })).not.toBeInTheDocument()
    expect(screen.getAllByText('مالك synthetic الحقيقي')[0]).toBeInTheDocument()
  })

  it('keeps an allowed section usable when other tenant endpoints deny access', async () => {
    state.me = meWith(['tenant.staff.view'])
    setHash('staff')
    const denied = () =>
      Promise.reject(new ApiError({ status: 403, code: 'FORBIDDEN', message: 'لا تملك هذه الصلاحية.' }))
    vi.mocked(clinicApi.getSettings).mockImplementation(denied)
    vi.mocked(clinicApi.listBranches).mockImplementation(denied)
    vi.mocked(clinicApi.listDepartments).mockImplementation(denied)
    vi.mocked(clinicApi.listDoctors).mockImplementation(denied)
    vi.mocked(clinicApi.listRoles).mockImplementation(denied)
    vi.mocked(clinicApi.listPermissions).mockImplementation(denied)
    vi.mocked(clinicApi.listAudit).mockImplementation(denied)

    renderPage()

    await waitFor(() => expect(screen.getAllByText('مالك synthetic الحقيقي')[0]).toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'إرسال الدعوة' })).not.toBeInTheDocument()
  })

  it('requires a reason in the branch status confirmation dialog', async () => {
    setHash('branches')
    renderPage()
    await waitFor(() => expect(screen.getByText('فرع synthetic الثاني')).toBeInTheDocument())

    fireEvent.click(screen.getAllByRole('button', { name: 'إيقاف' })[0]!)
    const dialog = screen.getByRole('dialog', { name: 'إيقاف الفرع' })
    expect(dialog).toBeInTheDocument()
    const confirm = screen.getByRole('button', { name: 'تأكيد' })
    expect(confirm).toBeDisabled()

    fireEvent.change(within(dialog).getByLabelText(/السبب/), { target: { value: 'Synthetic branch deactivation' } })
    expect(confirm).toBeEnabled()
    await act(async () => {
      fireEvent.click(confirm)
    })

    await waitFor(() =>
      expect(clinicApi.changeBranchStatus).toHaveBeenCalledWith('branch-two', 'closed', 'Synthetic branch deactivation'),
    )
  })

  it('shows a retryable error state when backend loading fails', async () => {
    vi.mocked(clinicApi.getSettings).mockRejectedValue(new Error('تعذر الاتصال بالخادم.'))

    renderPage()

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('تعذر تحميل بيانات العيادة'))
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument()
  })

  it('shows an honest unavailable tenant billing state and blocks checkout before D-19', async () => {
    setHash('billing')
    state.me = meWith([...allTenantPermissions, 'tenant.billing.view', 'tenant.invoices.manage'])

    renderPage()

    await waitFor(() => expect(screen.getByText(/لم يتم اختيار مزوّد دفع بعد/)).toBeInTheDocument())
    expect(screen.getByText('باقة العيادة الفردية')).toBeInTheDocument()
    expect(screen.getByText('INV-202611-0001')).toBeInTheDocument()
    const checkout = screen.getByRole('button', { name: 'متابعة الدفع' })
    expect(checkout).toBeDisabled()
    expect(billingApi.checkout).not.toHaveBeenCalled()
  })
})
