import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Copy,
  Layers3,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  SearchX,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react'
import { OwnerShell, type OwnerSection } from '../components/layout/OwnerShell'
import { FormField } from '../components/FormField'
import { useAuth } from '../auth/useAuth'
import { hasPlatformPermission } from '../auth/access'
import type { Navigate } from '../appRoutes'
import { ApiError } from '../lib/authApi'
import { billingApi, type BillingInvoice, type BillingRevenueRow } from '../lib/billingApi'
import {
  platformApi,
  type AuditEntry,
  type PlatformDashboard,
  type PlatformPlan,
  type PlatformUser,
  type Subscription,
  type Tenant,
} from '../lib/platformApi'
import { usePlatformResource, type ResourceState } from '../hooks/usePlatformResource'

type DialogState =
  | { kind: 'tenantCreate' }
  | { kind: 'tenantEdit'; tenant: Tenant }
  | { kind: 'tenantStatus'; tenant: Tenant; status: 'active' | 'suspended' }
  | { kind: 'ownerClinician'; tenant: Tenant; enabled: boolean }
  | { kind: 'planCreate' }
  | { kind: 'planArchive'; plan: PlatformPlan }
  | { kind: 'subscriptionCreate' }
  | { kind: 'subscriptionStatus'; subscription: Subscription; status: string }
  | { kind: 'ownerCreate' }
  | { kind: 'ownerActivate' }
  | { kind: 'userStatus'; user: PlatformUser; status: 'active' | 'suspended' }

type FormValues = {
  tenantId: string
  displayName: string
  slug: string
  timezone: string
  currencyCode: string
  countryCode: string
  planId: string
  name: string
  code: string
  description: string
  billingInterval: 'monthly' | 'yearly'
  priceMinor: string
  trialDays: string
  features: string
  doctors: string
  patients: string
  fullName: string
  email: string
  ownerClinician: 'false' | 'true'
  reason: string
  expiresAt: string
  token: string
  password: string
}

const blankForm: FormValues = {
  tenantId: '',
  displayName: '',
  slug: '',
  timezone: 'Asia/Riyadh',
  currencyCode: 'SAR',
  countryCode: 'SA',
  planId: '',
  name: '',
  code: '',
  description: '',
  billingInterval: 'monthly',
  priceMinor: '',
  trialDays: '14',
  features: '',
  doctors: '',
  patients: '',
  fullName: '',
  email: '',
  ownerClinician: 'false',
  reason: '',
  expiresAt: '',
  token: '',
  password: '',
}

const statusLabels: Record<string, string> = {
  trial: 'تجريبي',
  active: 'نشط',
  grace: 'فترة سماح',
  suspended: 'موقوف',
  expired: 'منتهي',
  cancelled: 'ملغي',
  draft: 'مسودة',
  open: 'مستحقة',
  paid: 'مدفوعة',
  failed: 'فاشلة',
  refunded: 'مستردة',
  partially_refunded: 'مستردة جزئياً',
  closed: 'مغلق',
  invited: 'مدعو',
  archived: 'مؤرشف',
}

const inputClass =
  'h-9 w-full rounded-sm border border-blue-100 bg-white px-3 text-right text-xs leading-4 text-slate-900 outline-none focus:ring-1 focus:ring-sky-950'
const buttonClass =
  'inline-flex h-9 items-center justify-center gap-1 rounded-sm bg-sky-950 px-3 text-xs font-semibold text-white transition-colors hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60'
const secondaryButtonClass =
  'inline-flex h-9 items-center justify-center gap-1 rounded-sm border border-blue-100 bg-white px-3 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60'

function sectionFromParam(value?: string): OwnerSection {
  return value === 'clinics' ||
    value === 'subscriptions' ||
    value === 'users' ||
    value === 'payments' ||
    value === 'audit'
    ? value
    : 'overview'
}

function statusLabel(value: string | null | undefined): string {
  if (!value) return '—'
  return statusLabels[value] ?? value
}

function statusClass(value: string | null | undefined): string {
  if (value === 'active' || value === 'paid') return 'bg-teal-200 text-emerald-700'
  if (value === 'trial' || value === 'open' || value === 'draft') return 'bg-blue-100 text-sky-950'
  if (value === 'refunded' || value === 'partially_refunded') return 'bg-amber-100 text-amber-800'
  if (value === 'suspended' || value === 'expired' || value === 'cancelled' || value === 'closed' || value === 'failed') {
    return 'bg-rose-200 text-red-800'
  }
  return 'bg-blue-50 text-zinc-600'
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(minor / 100)
  } catch {
    return `${(minor / 100).toLocaleString('en-US')} ${currency}`
  }
}

function errorText(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message
  if (cause instanceof Error) return cause.message
  return 'تعذر إكمال الطلب. يُرجى المحاولة لاحقاً.'
}

function fieldError(error: unknown, field: string): string {
  if (!(error instanceof ApiError)) return ''
  return error.fieldErrors[field]?.[0] ?? ''
}

function Header({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="text-right">
        <h1 className="text-xl font-semibold leading-7 text-slate-900">{title}</h1>
        <p className="mt-1 text-xs leading-5 text-zinc-600">{subtitle}</p>
      </div>
      {action}
    </div>
  )
}

function Panel({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return (
    <section className="rounded-lg bg-white p-4 shadow-[0px_1px_3px_0px_rgba(15,43,72,0.04)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-right">
          <h2 className="text-sm font-semibold leading-5 text-slate-900">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[11px] leading-4 text-zinc-600">{subtitle}</p> : null}
        </div>
      </div>
      {children}
    </section>
  )
}

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string
  value: number
  icon: typeof Building2
  tone: 'sky' | 'teal' | 'amber' | 'rose'
}) {
  const toneClass = {
    sky: 'bg-blue-50 text-sky-950',
    teal: 'bg-teal-100 text-emerald-800',
    amber: 'bg-amber-100 text-amber-800',
    rose: 'bg-rose-100 text-red-800',
  }[tone]
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-white p-4 shadow-[0px_1px_3px_0px_rgba(15,43,72,0.04)]">
      <div className="text-right">
        <p className="text-[11px] font-medium leading-4 text-zinc-600">{label}</p>
        <p className="mt-1 text-2xl font-semibold leading-8 text-slate-900">{value.toLocaleString('en-US')}</p>
      </div>
      <div className={`flex h-9 w-9 items-center justify-center rounded-md ${toneClass}`}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </div>
    </div>
  )
}

function ResourceView<T>({
  state,
  empty,
  children,
}: {
  state: ResourceState<T>
  empty: string
  children: (data: T) => ReactNode
}) {
  if (state.status === 'loading') {
    return (
      <div className="flex min-h-24 items-center justify-center gap-2 text-xs text-zinc-600" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        جارٍ تحميل البيانات من الخادم...
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="flex min-h-24 items-center gap-2 rounded-md bg-rose-50 p-3 text-xs text-red-800" role="alert">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {state.error}
      </div>
    )
  }
  if (state.data === null || (Array.isArray(state.data) && state.data.length === 0)) {
    return (
      <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-center text-xs text-zinc-600">
        <SearchX className="h-5 w-5 text-zinc-400" aria-hidden="true" />
        {empty}
      </div>
    )
  }
  return <>{children(state.data)}</>
}

function Pagination({
  page,
  total,
  pageSize,
  onChange,
}: {
  page: number
  total: number
  pageSize: number
  onChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-zinc-600">
      <span>
        صفحة {page} من {pages} — {total.toLocaleString('en-US')} نتيجة
      </span>
      <div className="flex gap-2">
        <button type="button" className={secondaryButtonClass} disabled={page <= 1} onClick={() => onChange(page - 1)}>
          السابق
        </button>
        <button type="button" className={secondaryButtonClass} disabled={page >= pages} onClick={() => onChange(page + 1)}>
          التالي
        </button>
      </div>
    </div>
  )
}

function StatusBadge({ value }: { value: string | null | undefined }) {
  return (
    <span className={`rounded-sm px-2 py-0.5 text-[10px] font-semibold ${statusClass(value)}`}>
      {statusLabel(value)}
    </span>
  )
}

function BillingInvoiceTable({ items }: { items: BillingInvoice[] }) {
  if (items.length === 0) return <EmptyTable message="لا توجد فواتير مطابقة." />
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-right text-xs">
        <thead className="bg-slate-50 text-[11px] font-semibold text-zinc-600">
          <tr>
            <th className="px-3 py-2">رقم الفاتورة</th>
            <th className="px-3 py-2">العيادة</th>
            <th className="px-3 py-2">المبلغ</th>
            <th className="px-3 py-2">الحالة</th>
            <th className="px-3 py-2">الفترة</th>
            <th className="px-3 py-2">الإصدار</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((invoice) => (
            <tr key={invoice.id} className="text-zinc-800">
              <td className="px-3 py-2 font-mono text-[11px]" dir="ltr">{invoice.invoiceNo}</td>
              <td className="px-3 py-2">{invoice.tenantName ?? '—'}</td>
              <td className="px-3 py-2" dir="ltr">{formatMoney(invoice.amountMinor, invoice.currencyCode)}</td>
              <td className="px-3 py-2"><StatusBadge value={invoice.status} /></td>
              <td className="px-3 py-2" dir="ltr">{formatDate(invoice.periodStart)} — {formatDate(invoice.periodEnd)}</td>
              <td className="px-3 py-2">{formatDate(invoice.issuedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BillingRevenueTable({ rows }: { rows: BillingRevenueRow[] }) {
  if (rows.length === 0) return <EmptyTable message="لا توجد إيرادات محصّلة ومؤكدة بعد." />
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-xs">
        <thead className="bg-slate-50 text-[11px] font-semibold text-zinc-600">
          <tr>
            <th className="px-3 py-2">العملة</th>
            <th className="px-3 py-2">الإجمالي</th>
            <th className="px-3 py-2">المسترد</th>
            <th className="px-3 py-2">الصافي</th>
            <th className="px-3 py-2">فواتير مدفوعة</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.currencyCode} className="text-zinc-800">
              <td className="px-3 py-2" dir="ltr">{row.currencyCode}</td>
              <td className="px-3 py-2" dir="ltr">{formatMoney(row.grossMinor, row.currencyCode)}</td>
              <td className="px-3 py-2" dir="ltr">{formatMoney(row.refundedMinor, row.currencyCode)}</td>
              <td className="px-3 py-2 font-semibold" dir="ltr">{formatMoney(row.netMinor, row.currencyCode)}</td>
              <td className="px-3 py-2">{row.paidInvoiceCount.toLocaleString('en-US')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EmptyTable({ message }: { message: string }) {
  return (
    <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-center text-xs text-zinc-600">
      <SearchX className="h-5 w-5 text-zinc-400" aria-hidden="true" />
      {message}
    </div>
  )
}

export function PlatformOwnerDashboardPage({
  navigate,
  section: sectionParam,
}: {
  navigate: Navigate
  section?: string
}) {
  const { me } = useAuth()
  const section = sectionFromParam(sectionParam)
  const [searchInput, setSearchInput] = useState('')
  const [query, setQuery] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [form, setForm] = useState<FormValues>(blankForm)
  const [formError, setFormError] = useState('')
  const [lastError, setLastError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const [tenantPage, setTenantPage] = useState(1)
  const [tenantStatus, setTenantStatus] = useState('')
  const [tenantSort, setTenantSort] = useState<'name' | 'created' | 'status' | 'expiry'>('name')
  const [planPage, setPlanPage] = useState(1)
  const [subscriptionPage, setSubscriptionPage] = useState(1)
  const [subscriptionStatus, setSubscriptionStatus] = useState('')
  const [usersPage, setUsersPage] = useState(1)
  const [userScope, setUserScope] = useState<'all' | 'platform' | 'tenant'>('all')
  const [auditPage, setAuditPage] = useState(1)
  const [billingPage, setBillingPage] = useState(1)
  const [billingSubscriptionId, setBillingSubscriptionId] = useState('')
  const [refundInvoiceId, setRefundInvoiceId] = useState('')
  const [refundAmount, setRefundAmount] = useState('')
  const [refundReason, setRefundReason] = useState('')
  const [billingActionError, setBillingActionError] = useState('')
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null)
  const [historyTenantId, setHistoryTenantId] = useState<string | null>(null)
  const [activation, setActivation] = useState<{ token: string; expiresAt: string } | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchInput.trim()), 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  const canViewTenants = hasPlatformPermission(me, 'platform.tenants.view')
  const canManageTenants = hasPlatformPermission(me, 'platform.tenants.manage')
  const canViewPlans = hasPlatformPermission(me, 'platform.plans.view')
  const canManagePlans = hasPlatformPermission(me, 'platform.plans.manage')
  const canViewSubscriptions = hasPlatformPermission(me, 'platform.subscriptions.view')
  const canManageSubscriptions = hasPlatformPermission(me, 'platform.subscriptions.manage')
  const canViewUsers = hasPlatformPermission(me, 'platform.users.view')
  const canManageUsers = hasPlatformPermission(me, 'platform.users.manage')
  const canViewAudit = hasPlatformPermission(me, 'platform.audit.view')
  const canViewBilling =
    hasPlatformPermission(me, 'platform.invoices.view') || hasPlatformPermission(me, 'platform.payments.view')
  const canManageBilling =
    hasPlatformPermission(me, 'platform.invoices.manage') || hasPlatformPermission(me, 'platform.payments.manage')

  const dashboard = usePlatformResource<PlatformDashboard>(() => platformApi.dashboard(), 'dashboard', canViewTenants)
  const tenants = usePlatformResource(
    () => platformApi.listTenants({ page: tenantPage, pageSize: 10, search: query, status: tenantStatus, sort: tenantSort }),
    `tenants:${query}:${tenantPage}:${tenantStatus}:${tenantSort}`,
    canViewTenants,
  )
  const plans = usePlatformResource(
    () => platformApi.listPlans({ page: planPage, pageSize: 10, search: query }),
    `plans:${query}:${planPage}`,
    canViewPlans,
  )
  const subscriptions = usePlatformResource(
    () => platformApi.listSubscriptions({ page: subscriptionPage, pageSize: 10, search: query, status: subscriptionStatus }),
    `subscriptions:${query}:${subscriptionPage}:${subscriptionStatus}`,
    canViewSubscriptions,
  )
  const users = usePlatformResource(
    () => platformApi.listUsers({ page: usersPage, pageSize: 10, search: query, scope: userScope }),
    `users:${query}:${usersPage}:${userScope}`,
    canViewUsers,
  )
  const audit = usePlatformResource(
    () => platformApi.audit({ page: auditPage, pageSize: 10, search: query }),
    `audit:${query}:${auditPage}`,
    canViewAudit,
  )
  const billingInvoices = usePlatformResource(
    () => billingApi.listInvoices({ page: billingPage, pageSize: 10 }),
    `billing-invoices:${billingPage}`,
    canViewBilling,
  )
  const billingRevenue = usePlatformResource(() => billingApi.revenue(), 'billing-revenue', canViewBilling)
  const billingSummary = usePlatformResource(() => billingApi.summary(), 'billing-summary', canViewBilling)
  const tenantDetail = usePlatformResource<Tenant | null>(
    () => (selectedTenantId ? platformApi.getTenant(selectedTenantId) : Promise.resolve(null)),
    `tenant-detail:${selectedTenantId}`,
    Boolean(selectedTenantId) && canViewTenants,
  )
  const subscriptionHistory = usePlatformResource(
    () => (historyTenantId ? platformApi.tenantSubscriptionHistory(historyTenantId) : Promise.resolve({ items: [] })),
    `subscription-history:${historyTenantId}`,
    Boolean(historyTenantId) && canViewSubscriptions,
  )

  const planOptions = useMemo(() => plans.state.data?.items ?? [], [plans.state.data])
  const tenantOptions = useMemo(() => tenants.state.data?.items ?? [], [tenants.state.data])
  const providerReady = billingSummary.state.data?.providerConfigured === true

  const navigateSection = useCallback(
    (next: OwnerSection) => {
      navigate('owner', { section: next })
    },
    [navigate],
  )

  function updateForm<K extends keyof FormValues>(field: K, value: FormValues[K]) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  function openDialog(next: DialogState) {
    const initial: FormValues = { ...blankForm }
    if (next.kind === 'tenantEdit') {
      initial.displayName = next.tenant.name
      initial.timezone = next.tenant.timezone
      initial.currencyCode = next.tenant.currencyCode
      initial.countryCode = next.tenant.countryCode ?? ''
    }
    if (next.kind === 'tenantCreate' || next.kind === 'ownerClinician') {
      initial.ownerClinician = next.kind === 'ownerClinician' ? String(next.enabled) as 'false' | 'true' : 'false'
    }
    if (next.kind === 'ownerCreate' || next.kind === 'subscriptionCreate') {
      initial.planId = planOptions[0]?.id ?? ''
      initial.tenantId = tenantOptions[0]?.id ?? ''
    }
    setForm(initial)
    setFormError('')
    setLastError(null)
    setDialog(next)
  }

  function validateForm(): string | null {
    if (!dialog) return 'لا يوجد نموذج مفتوح.'
    if (dialog.kind === 'planArchive') return null
    if (dialog.kind === 'ownerActivate') {
      if (form.token.trim().length < 20) return 'أدخل رمز تفعيل صالحاً.'
      if (form.password.length < 12) return 'كلمة المرور يجب ألا تقل عن 12 حرفاً.'
      return null
    }
    if (form.reason.trim().length < 8) {
      return 'سبب العملية مطلوب (8 أحرف على الأقل).'
    }
    switch (dialog.kind) {
      case 'tenantCreate':
        return form.displayName.trim().length >= 2 && /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(form.slug) && form.planId
          ? null
          : 'أدخل اسم عيادة ورابطاً صالحاً واختر باقة.'
      case 'tenantEdit':
        return form.displayName.trim().length >= 2 ? null : 'اسم العيادة مطلوب.'
      case 'planCreate':
        return form.name.trim().length >= 2 && form.code.trim().length >= 3 && Number(form.priceMinor) >= 0
          ? null
          : 'أدخل اسم باقة ومعرّفاً وسعراً صالحاً.'
      case 'subscriptionCreate':
        return form.planId && form.expiresAt ? null : 'اختر باقة وحدد تاريخ انتهاء صالحاً.'
      case 'ownerCreate':
        return form.fullName.trim().length >= 2 && form.email.includes('@') ? null : 'أدخل اسم مالك العيادة وبريداً صالحاً.'
      case 'tenantStatus':
      case 'subscriptionStatus':
      case 'userStatus':
        return null
      default:
        return null
    }
  }

  async function submitDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dialog) return
    const validationError = validateForm()
    if (validationError) {
      setFormError(validationError)
      return
    }
    setBusy(true)
    setFormError('')
    try {
      const reason = form.reason.trim()
      switch (dialog.kind) {
        case 'tenantCreate': {
          await platformApi.createTenant({
            displayName: form.displayName.trim(),
            slug: form.slug.trim(),
            timezone: form.timezone.trim() || 'Asia/Riyadh',
            currencyCode: form.currencyCode.trim().toUpperCase(),
            countryCode: form.countryCode.trim().toUpperCase() || undefined,
            planId: form.planId,
            ownerClinician: form.ownerClinician === 'true',
            reason,
          })
          tenants.reload()
          dashboard.reload()
          setAnnouncement('تم إنشاء العيادة وتهيئة اشتراكها التجريبي بنجاح.')
          break
        }
        case 'tenantEdit': {
          await platformApi.updateTenant(dialog.tenant.id, {
            displayName: form.displayName.trim(),
            timezone: form.timezone.trim(),
            currencyCode: form.currencyCode.trim().toUpperCase(),
            countryCode: form.countryCode.trim().toUpperCase() || undefined,
            reason,
          })
          tenants.reload()
          tenantDetail.reload()
          setAnnouncement('تم تحديث بيانات العيادة.')
          break
        }
        case 'tenantStatus': {
          await platformApi.changeTenantStatus(dialog.tenant.id, dialog.status, reason)
          tenants.reload()
          dashboard.reload()
          tenantDetail.reload()
          setAnnouncement(dialog.status === 'suspended' ? 'تم إيقاف العيادة وتسجيل السبب.' : 'تم تفعيل العيادة وتسجيل السبب.')
          break
        }
        case 'ownerClinician': {
          await platformApi.setOwnerClinician(dialog.tenant.id, form.ownerClinician === 'true', reason)
          tenants.reload()
          tenantDetail.reload()
          setAnnouncement(
            form.ownerClinician === 'true'
              ? 'تم تفعيل صلاحيات الطبيب للمالك وتسجيل التغيير في سجل العمليات.'
              : 'تم إيقاف صلاحيات الطبيب للمالك وتسجيل التغيير في سجل العمليات.',
          )
          break
        }
        case 'planCreate': {
          const limits: Record<string, number> = {}
          if (form.doctors) limits.doctors = Number(form.doctors)
          if (form.patients) limits.patients = Number(form.patients)
          await platformApi.createPlan({
            code: form.code.trim().toLowerCase(),
            name: form.name.trim(),
            description: form.description.trim() || undefined,
            billingInterval: form.billingInterval,
            priceMinor: Math.max(0, Math.round(Number(form.priceMinor))),
            currencyCode: form.currencyCode.trim().toUpperCase(),
            trialDays: Math.max(0, Math.min(365, Number(form.trialDays) || 0)),
            features: form.features.split(',').map((item) => item.trim()).filter(Boolean),
            limits,
          })
          plans.reload()
          setAnnouncement('تم إنشاء الباقة وحفظ ميزاتها وحدودها.')
          break
        }
        case 'planArchive': {
          await platformApi.updatePlan(dialog.plan.id, { status: 'archived' })
          plans.reload()
          setAnnouncement('تم أرشفة الباقة.')
          break
        }
        case 'subscriptionCreate': {
          await platformApi.createSubscription(form.tenantId || tenantOptions[0]?.id || '', {
            planId: form.planId,
            status: 'active',
            expiresAt: new Date(form.expiresAt).toISOString(),
            reason,
          })
          subscriptions.reload()
          tenants.reload()
          dashboard.reload()
          setAnnouncement('تم تعيين الباقة للعيادة وتسجيل التغيير في السجل.')
          break
        }
        case 'subscriptionStatus': {
          await platformApi.changeSubscriptionStatus(dialog.subscription.id, dialog.status, reason)
          subscriptions.reload()
          subscriptionHistory.reload()
          dashboard.reload()
          setAnnouncement('تم تحديث حالة الاشتراك وتسجيل السبب.')
          break
        }
        case 'ownerCreate': {
          const result = await platformApi.provisionOwner({
            tenantId: form.tenantId || tenantOptions[0]?.id || '',
            fullName: form.fullName.trim(),
            email: form.email.trim().toLowerCase(),
            reason,
          })
          users.reload()
          tenants.reload()
          setActivation({ token: result.activationToken, expiresAt: result.expiresAt })
          setAnnouncement('تم إنشاء حساب المالك. انسخ رمز التفعيل وأرسله له عبر قناة معتمدة.')
          break
        }
        case 'ownerActivate': {
          await platformApi.activateOwner(form.token.trim(), form.password)
          setAnnouncement('تم تفعيل الحساب وإنشاء كلمة المرور بنجاح.')
          break
        }
        case 'userStatus': {
          await platformApi.changeUserStatus(dialog.user.id, dialog.status, reason)
          users.reload()
          setAnnouncement(dialog.status === 'suspended' ? 'تم إيقاف الحساب وإبطال جلساته.' : 'تم تفعيل الحساب.')
          break
        }
      }
      setDialog(null)
    } catch (cause) {
      setFormError(errorText(cause))
      setLastError(cause instanceof ApiError ? cause : null)
    } finally {
      setBusy(false)
    }
  }

  function reloadBilling() {
    billingInvoices.reload()
    billingRevenue.reload()
    billingSummary.reload()
    subscriptions.reload()
  }

  async function runBillingAction(action: 'issue' | 'refund' | 'expire' | 'renewals' | 'notifications') {
    setBusy(true)
    setBillingActionError('')
    try {
      switch (action) {
        case 'issue': {
          if (!billingSubscriptionId) {
            setBillingActionError('اختر اشتراكاً لإصدار فاتورة.')
            return
          }
          await billingApi.createInvoice({ subscriptionId: billingSubscriptionId })
          reloadBilling()
          setAnnouncement('تم إصدار الفاتورة من بيانات الباقة المخزّنة. لم يتم تحصيل أي مبلغ.')
          break
        }
        case 'refund': {
          const amount = Math.round(Number(refundAmount))
          if (!refundInvoiceId || !Number.isFinite(amount) || amount <= 0 || refundReason.trim().length < 8) {
            setBillingActionError('اختر فاتورة وأدخل مبلغاً صحيحاً وسبباً من 8 أحرف على الأقل.')
            return
          }
          const result = await billingApi.requestRefund({
            invoiceId: refundInvoiceId,
            amountMinor: amount,
            reason: refundReason.trim(),
          })
          reloadBilling()
          setRefundAmount('')
          setRefundReason('')
          setAnnouncement(
            result.status === 'succeeded'
              ? 'تم تنفيذ الاسترداد وتسجيله بعد التحقق من المزوّد.'
              : 'أخفق المزوّد في تنفيذ الاسترداد؛ لم يتم اعتماد أي مبلغ مسترد.',
          )
          break
        }
        case 'expire': {
          const result = await billingApi.expireSubscriptions()
          reloadBilling()
          setAnnouncement(
            result.expired > 0 ? `تم انتهاء ${result.expired} اشتراك متأخر.` : 'لا توجد اشتراكات متأخرة حالياً.',
          )
          break
        }
        case 'renewals': {
          const result = await billingApi.generateRenewals()
          reloadBilling()
          setAnnouncement(`تم فحص ${result.scanned} اشتراكاً وإنشاء ${result.created} فاتورة تجديد.`)
          break
        }
        case 'notifications': {
          const result = await billingApi.processNotifications()
          setAnnouncement(
            result.unavailable
              ? `تم فحص ${result.scanned} إشعاراً؛ لم يتم تسليم أي إشعار لعدم تهيئة قناة الإرسال.`
              : `تم تسليم ${result.delivered} إشعاراً.`,
          )
          break
        }
      }
    } catch (cause) {
      const message = errorText(cause)
      setBillingActionError(message)
      setLastError(cause instanceof ApiError ? cause : null)
      setAnnouncement('')
    } finally {
      setBusy(false)
    }
  }

  function changeQuery(value: string) {
    setSearchInput(value)
    setTenantPage(1)
    setPlanPage(1)
    setSubscriptionPage(1)
    setUsersPage(1)
    setAuditPage(1)
  }

  function renderDialog() {
    if (!dialog) return null
    const title = {
      tenantCreate: 'إنشاء عيادة جديدة',
      tenantEdit: 'تعديل بيانات العيادة',
      tenantStatus: dialog.kind === 'tenantStatus' && dialog.status === 'suspended' ? 'إيقاف العيادة' : 'تفعيل العيادة',
      ownerClinician: dialog.kind === 'ownerClinician' && dialog.enabled ? 'تفعيل صلاحيات الطبيب للمالك' : 'إيقاف صلاحيات الطبيب للمالك',
      planCreate: 'إنشاء باقة جديدة',
      planArchive: 'أرشفة الباقة',
      subscriptionCreate: 'تعيين باقة لعيادة',
      subscriptionStatus: 'تغيير حالة الاشتراك',
      ownerCreate: 'إنشاء مالك عيادة',
      ownerActivate: 'تفعيل حساب مالك عيادة',
      userStatus: dialog.kind === 'userStatus' && dialog.status === 'suspended' ? 'إيقاف الحساب' : 'تفعيل الحساب',
    }[dialog.kind]

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" role="presentation">
        <form
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onSubmit={submitDialog}
          className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            <button type="button" aria-label="إغلاق" onClick={() => setDialog(null)} className="text-zinc-500 hover:text-slate-900">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3">
            {dialog.kind === 'tenantCreate' || dialog.kind === 'tenantEdit' ? (
              <>
                <FormField id="tenant-name" label="اسم العيادة" error={fieldError(lastError,'displayName')}>
                  <input id="tenant-name" className={inputClass} value={form.displayName} onChange={(event) => updateForm('displayName', event.target.value)} />
                </FormField>
                {dialog.kind === 'tenantCreate' ? (
                  <FormField id="tenant-slug" label="رابط العيادة (slug)" error={fieldError(lastError, 'slug')}>
                    <input id="tenant-slug" dir="ltr" className={inputClass} value={form.slug} onChange={(event) => updateForm('slug', event.target.value.toLowerCase())} placeholder="clinic-name" />
                  </FormField>
                ) : null}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <FormField id="tenant-timezone" label="المنطقة الزمنية">
                    <input id="tenant-timezone" dir="ltr" className={inputClass} value={form.timezone} onChange={(event) => updateForm('timezone', event.target.value)} />
                  </FormField>
                  <FormField id="tenant-currency" label="العملة">
                    <input id="tenant-currency" dir="ltr" className={inputClass} value={form.currencyCode} onChange={(event) => updateForm('currencyCode', event.target.value.toUpperCase())} />
                  </FormField>
                  <FormField id="tenant-country" label="الدولة">
                    <input id="tenant-country" dir="ltr" className={inputClass} value={form.countryCode} onChange={(event) => updateForm('countryCode', event.target.value.toUpperCase())} />
                  </FormField>
                </div>
                {dialog.kind === 'tenantCreate' ? (
                  <>
                    <FormField id="tenant-plan" label="الباقة الابتدائية">
                      <select id="tenant-plan" className={inputClass} value={form.planId} onChange={(event) => updateForm('planId', event.target.value)}>
                        <option value="">اختر باقة نشطة</option>
                        {planOptions.filter((plan) => plan.status === 'active').map((plan) => (
                          <option key={plan.id} value={plan.id}>{plan.name}</option>
                        ))}
                      </select>
                    </FormField>
                    <FormField id="tenant-owner-clinician" label="صلاحية الطبيب للمالك (اختيارية)">
                      <select
                        id="tenant-owner-clinician"
                        className={inputClass}
                        value={form.ownerClinician}
                        onChange={(event) => updateForm('ownerClinician', event.target.value as 'false' | 'true')}
                      >
                        <option value="false">غير مفعّلة</option>
                        <option value="true">مفعّلة</option>
                      </select>
                    </FormField>
                  </>
                ) : null}
              </>
            ) : null}

            {dialog.kind === 'ownerClinician' ? (
              <>
                <p className="text-[11px] leading-5 text-zinc-700">
                  تُغيّر هذه العملية قدرة مالك العيادة على استخدام الصلاحيات السريرية فقط، ولا تمنح صلاحيات المنصة أو تعديل أدوار النظام.
                </p>
                <FormField id="owner-clinician-enabled" label="حالة صلاحية الطبيب للمالك">
                  <select
                    id="owner-clinician-enabled"
                    className={inputClass}
                    value={form.ownerClinician}
                    onChange={(event) => updateForm('ownerClinician', event.target.value as 'false' | 'true')}
                  >
                    <option value="false">إيقاف الصلاحيات السريرية</option>
                    <option value="true">تفعيل الصلاحيات السريرية</option>
                  </select>
                </FormField>
              </>
            ) : null}

            {dialog.kind === 'planCreate' ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="plan-code" label="معرّف الباقة">
                    <input id="plan-code" dir="ltr" className={inputClass} value={form.code} onChange={(event) => updateForm('code', event.target.value)} />
                  </FormField>
                  <FormField id="plan-name" label="اسم الباقة">
                    <input id="plan-name" className={inputClass} value={form.name} onChange={(event) => updateForm('name', event.target.value)} />
                  </FormField>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <FormField id="plan-price" label="السعر (هللة)">
                    <input id="plan-price" type="number" min="0" className={inputClass} value={form.priceMinor} onChange={(event) => updateForm('priceMinor', event.target.value)} />
                  </FormField>
                  <FormField id="plan-currency" label="العملة">
                    <input id="plan-currency" dir="ltr" className={inputClass} value={form.currencyCode} onChange={(event) => updateForm('currencyCode', event.target.value.toUpperCase())} />
                  </FormField>
                  <FormField id="plan-trial" label="أيام التجربة">
                    <input id="plan-trial" type="number" min="0" max="365" className={inputClass} value={form.trialDays} onChange={(event) => updateForm('trialDays', event.target.value)} />
                  </FormField>
                </div>
                <FormField id="plan-interval" label="دورة الفوترة">
                  <select id="plan-interval" className={inputClass} value={form.billingInterval} onChange={(event) => updateForm('billingInterval', event.target.value as FormValues['billingInterval'])}>
                    <option value="monthly">شهري</option>
                    <option value="yearly">سنوي</option>
                  </select>
                </FormField>
                <FormField id="plan-features" label="الميزات (افصل بينها بفاصلة)">
                  <input id="plan-features" className={inputClass} value={form.features} onChange={(event) => updateForm('features', event.target.value)} />
                </FormField>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="plan-doctors" label="حد الأطباء">
                    <input id="plan-doctors" type="number" min="0" className={inputClass} value={form.doctors} onChange={(event) => updateForm('doctors', event.target.value)} />
                  </FormField>
                  <FormField id="plan-patients" label="حد المرضى">
                    <input id="plan-patients" type="number" min="0" className={inputClass} value={form.patients} onChange={(event) => updateForm('patients', event.target.value)} />
                  </FormField>
                </div>
              </>
            ) : null}

            {dialog.kind === 'subscriptionCreate' ? (
              <>
                <FormField id="subscription-tenant" label="العيادة">
                  <select id="subscription-tenant" className={inputClass} value={form.tenantId || tenantOptions[0]?.id || ''} onChange={(event) => updateForm('tenantId', event.target.value)}>
                    {tenantOptions.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
                  </select>
                </FormField>
                <FormField id="subscription-plan" label="الباقة">
                  <select id="subscription-plan" className={inputClass} value={form.planId} onChange={(event) => updateForm('planId', event.target.value)}>
                    <option value="">اختر باقة</option>
                    {planOptions.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
                  </select>
                </FormField>
                <FormField id="subscription-expiry" label="تاريخ الانتهاء">
                  <input id="subscription-expiry" type="datetime-local" className={inputClass} value={form.expiresAt} onChange={(event) => updateForm('expiresAt', event.target.value)} />
                </FormField>
              </>
            ) : null}

            {dialog.kind === 'ownerCreate' ? (
              <>
                <FormField id="owner-tenant" label="العيادة">
                  <select id="owner-tenant" className={inputClass} value={form.tenantId || tenantOptions[0]?.id || ''} onChange={(event) => updateForm('tenantId', event.target.value)}>
                    {tenantOptions.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
                  </select>
                </FormField>
                <FormField id="owner-name" label="اسم مالك العيادة">
                  <input id="owner-name" className={inputClass} value={form.fullName} onChange={(event) => updateForm('fullName', event.target.value)} />
                </FormField>
                <FormField id="owner-email" label="البريد الإلكتروني">
                  <input id="owner-email" type="email" dir="ltr" className={inputClass} value={form.email} onChange={(event) => updateForm('email', event.target.value)} />
                </FormField>
              </>
            ) : null}

            {dialog.kind === 'ownerActivate' ? (
              <>
                <FormField id="activation-token" label="رمز التفعيل لمرة واحدة">
                  <textarea id="activation-token" dir="ltr" rows={3} className={inputClass} value={form.token} onChange={(event) => updateForm('token', event.target.value)} />
                </FormField>
                <FormField id="activation-password" label="كلمة المرور الجديدة" error={fieldError(lastError, 'password')}>
                  <input id="activation-password" type="password" dir="ltr" className={inputClass} value={form.password} onChange={(event) => updateForm('password', event.target.value)} />
                </FormField>
              </>
            ) : null}

            {dialog.kind !== 'planArchive' && dialog.kind !== 'ownerActivate' && dialog.kind !== 'tenantEdit' ? (
              <FormField id="reason" label="سبب العملية (يُسجّل في سجل العمليات)">
                <textarea id="reason" rows={2} className={inputClass} value={form.reason} onChange={(event) => updateForm('reason', event.target.value)} />
              </FormField>
            ) : dialog.kind === 'tenantEdit' ? (
              <FormField id="reason" label="سبب التعديل (يُسجّل في سجل العمليات)">
                <textarea id="reason" rows={2} className={inputClass} value={form.reason} onChange={(event) => updateForm('reason', event.target.value)} />
              </FormField>
            ) : null}

            {dialog.kind === 'tenantStatus' || dialog.kind === 'subscriptionStatus' || dialog.kind === 'userStatus' || dialog.kind === 'ownerClinician' ? (
              <div className="flex items-start gap-2 rounded-md bg-amber-50 p-3 text-[11px] leading-5 text-amber-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {dialog.kind === 'ownerClinician'
                  ? 'سيُسجّل التغيير في سجل العمليات مع المنفذ والسبب والتوقيت والقيمة السابقة والجديدة.'
                  : 'سيتم تنفيذ التغيير على الخادم فقط بعد تأكيد السبب، مع إبطال الجلسات عند الإيقاف.'}
              </div>
            ) : null}

            {formError ? (
              <p role="alert" className="flex items-center gap-1 text-[11px] font-medium text-rose-600">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                {formError}
              </p>
            ) : null}
          </div>

          <div className="mt-5 flex items-center justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setDialog(null)}>إلغاء</button>
            <button type="submit" className={buttonClass} disabled={busy}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
              تأكيد
            </button>
          </div>
        </form>
      </div>
    )
  }

  return (
    <OwnerShell
      section={section}
      navigate={navigateSection}
      onAction={setAnnouncement}
      query={searchInput}
      onQueryChange={changeQuery}
    >
      {announcement ? (
        <div role="status" aria-live="polite" className="mb-4 flex items-center justify-between gap-2 rounded-md bg-emerald-50 p-3 text-xs text-emerald-800">
          <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{announcement}</span>
          <button type="button" aria-label="إخفاء التنبيه" onClick={() => setAnnouncement('')}><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
        </div>
      ) : null}

      {activation ? (
        <div role="status" className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">رمز تفعيل مالك العيادة (يظهر مرة واحدة):</span>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => navigator.clipboard?.writeText(activation.token).catch(() => undefined)}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" /> نسخ
            </button>
          </div>
          <code dir="ltr" className="mt-2 block break-all rounded bg-white p-2 font-mono text-[11px]">{activation.token}</code>
          <p className="mt-1 text-[11px]">صالح حتى {formatDate(activation.expiresAt)}. لا تخزنه في المتصفح أو-localStorage؛ أرسله عبر قناة معتمدة.</p>
          <button type="button" className="mt-2 text-[11px] font-semibold underline" onClick={() => setActivation(null)}>أخفي الرمز</button>
        </div>
      ) : null}

      {section === 'overview' ? (
        <div className="space-y-5">
          <Header title="لوحة مالك المنصة" subtitle="مؤشرات المنصة من قاعدة البيانات مباشرة، بدون بيانات مرضى أو مدفوعات وهمية." />
          <ResourceView state={dashboard.state} empty="لا توجد مؤشرات متاحة.">
            {(data) => (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label="إجمالي العيادات" value={data.metrics.totalClinics} icon={Building2} tone="sky" />
                <StatCard label="عيادات نشطة" value={data.metrics.activeClinics} icon={ShieldCheck} tone="teal" />
                <StatCard label="اشتراكات نشطة" value={data.metrics.activeSubscriptions} icon={Layers3} tone="teal" />
                <StatCard label="اشتراكات منتهية" value={data.metrics.expiredSubscriptions} icon={AlertCircle} tone="rose" />
                <StatCard label="عيادات تجريبية" value={data.metrics.trialClinics} icon={ClipboardList} tone="amber" />
                <StatCard label="عيادات موقوفة" value={data.metrics.suspendedClinics} icon={ShieldAlert} tone="rose" />
                <StatCard label="عيادات جديدة خلال 30 يوماً" value={data.metrics.newClinicsLast30Days} icon={Building2} tone="sky" />
              </div>
            )}
          </ResourceView>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Panel title="أحدث العيادات" subtitle="من سجل العيادات في الخادم">
              <ResourceView state={tenants.state} empty="لا توجد عيادات بعد.">
                {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد عيادات مطابقة للبحث." /> : (
                  <div className="space-y-2">
                    {data.items.slice(0, 6).map((tenant) => (
                      <button key={tenant.id} type="button" onClick={() => setSelectedTenantId(tenant.id)} className="flex w-full items-center justify-between gap-2 rounded-md border border-blue-100 p-2 text-right hover:bg-slate-50">
                        <span className="text-xs font-semibold text-slate-900">{tenant.name}</span>
                        <StatusBadge value={tenant.status} />
                      </button>
                    ))}
                  </div>
                )}
              </ResourceView>
            </Panel>
            <Panel title="آخر عمليات المنصة" subtitle="سجل تدقيق للعمليات الإدارية فقط">
              <ResourceView state={audit.state} empty="لا توجد عمليات مسجلة بعد.">
                {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد عمليات مطابقة للبحث." /> : (
                  <div className="space-y-2">
                    {data.items.slice(0, 6).map((entry) => (
                      <div key={entry.id} className="rounded-md border border-blue-100 p-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">{entry.action}</span>
                          <span className="text-[10px] text-zinc-500">{formatDate(entry.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-600">{entry.actorName} — {entry.targetType}</p>
                      </div>
                    ))}
                  </div>
                )}
              </ResourceView>
            </Panel>
          </div>
        </div>
      ) : null}

      {section === 'clinics' ? (
        <div className="space-y-5">
          <Header
            title="إدارة العيادات"
            subtitle="قائمة العيادات من الخادم مع بحث وتصفية وترقيم صفحات."
            action={canManageTenants ? <button type="button" className={buttonClass} onClick={() => openDialog({ kind: 'tenantCreate' })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> عيادة جديدة</button> : null}
          />
          <Panel title="العيادات" subtitle="يمكن عرض التفاصيل وتعديل البيانات وتغيير الحالة مع تسجيل السبب.">
            <div className="mb-3 flex flex-wrap gap-2">
              <select aria-label="تصفية حالة العيادة" className={inputClass + ' w-auto'} value={tenantStatus} onChange={(event) => { setTenantStatus(event.target.value); setTenantPage(1) }}>
                <option value="">كل الحالات</option>
                <option value="trial">تجريبي</option>
                <option value="active">نشط</option>
                <option value="suspended">موقوف</option>
                <option value="expired">منتهي</option>
              </select>
              <select aria-label="ترتيب العيادات" className={inputClass + ' w-auto'} value={tenantSort} onChange={(event) => setTenantSort(event.target.value as typeof tenantSort)}>
                <option value="name">الاسم</option>
                <option value="created">الأحدث</option>
                <option value="status">الحالة</option>
                <option value="expiry">الانتهاء</option>
              </select>
            </div>
            <ResourceView state={tenants.state} empty="لا توجد عيادات بعد.">
              {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد عيادات مطابقة للبحث." /> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-right text-xs">
                    <thead className="border-b border-blue-100 text-[11px] text-zinc-600">
                      <tr><th className="p-2">العيادة</th><th className="p-2">الحالة</th><th className="p-2">الاشتراك</th><th className="p-2">الانتهاء</th><th className="p-2">الإجراءات</th></tr>
                    </thead>
                    <tbody>
                      {data.items.map((tenant) => (
                        <tr key={tenant.id} className="border-b border-blue-50">
                          <td className="p-2">
                            <button type="button" className="font-semibold text-sky-900 hover:underline" onClick={() => setSelectedTenantId(tenant.id)}>{tenant.name}</button>
                            <p dir="ltr" className="mt-0.5 text-[10px] text-zinc-500">{tenant.slug}</p>
                          </td>
                          <td className="p-2"><StatusBadge value={tenant.status} /></td>
                          <td className="p-2"><StatusBadge value={tenant.subscriptionStatus} /></td>
                          <td className="p-2 text-zinc-600">{formatDate(tenant.subscriptionExpiresAt)}</td>
                          <td className="p-2">
                            <div className="flex flex-wrap gap-1">
                              <button type="button" className={secondaryButtonClass} onClick={() => setSelectedTenantId(tenant.id)}>تفاصيل</button>
                              {canManageTenants ? (
                                <>
                                  <button type="button" className={secondaryButtonClass} onClick={() => openDialog({ kind: 'tenantEdit', tenant })}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> تعديل</button>
                                  {tenant.status === 'suspended' ? (
                                    <button type="button" className={buttonClass} onClick={() => openDialog({ kind: 'tenantStatus', tenant, status: 'active' })}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> إعادة تفعيل</button>
                                  ) : tenant.status !== 'closed' ? (
                                    <button type="button" className={secondaryButtonClass} onClick={() => openDialog({ kind: 'tenantStatus', tenant, status: 'suspended' })}>إيقاف</button>
                                  ) : null}
                                  <button
                                    type="button"
                                    className={secondaryButtonClass}
                                    aria-label={`صلاحية الطبيب للمالك في ${tenant.name}`}
                                    onClick={() => openDialog({ kind: 'ownerClinician', tenant, enabled: !tenant.ownerClinician })}
                                  >
                                    {tenant.ownerClinician ? 'إيقاف صلاحية الطبيب للمالك' : 'تفعيل صلاحية الطبيب للمالك'}
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </ResourceView>
            <Pagination page={tenantPage} total={tenants.state.data?.total ?? 0} pageSize={10} onChange={setTenantPage} />
          </Panel>

          {selectedTenantId ? (
            <Panel title="تفاصيل العيادة" subtitle="بيانات إدارية فقط — لا تشمل السجلات الطبية أو بيانات المرضى.">
              <ResourceView state={tenantDetail.state} empty="لم يتم العثور على العيادة.">
                {(detail) => !detail ? null : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <div><p className="text-[11px] text-zinc-500">الاسم</p><p className="text-xs font-semibold">{detail.name}</p></div>
                    <div><p className="text-[11px] text-zinc-500">الحالة</p><StatusBadge value={detail.status} /></div>
                    <div><p className="text-[11px] text-zinc-500">الباقة</p><p className="text-xs font-semibold">{detail.planName ?? '—'}</p></div>
                    <div><p className="text-[11px] text-zinc-500">الفروع / المستخدمون</p><p className="text-xs font-semibold">{detail.branchCount} / {detail.userCount}</p></div>
                    <div>
                      <p className="text-[11px] text-zinc-500">صلاحية الطبيب للمالك</p>
                      <p className="text-xs font-semibold">{detail.ownerClinician ? 'مفعّلة' : 'غير مفعّلة'}</p>
                    </div>
                    <div className="sm:col-span-2 xl:col-span-4">
                      <p className="text-[11px] text-zinc-500">مالكو العيادة</p>
                      {detail.owners.length === 0 ? <p className="text-xs text-zinc-600">لا يوجد مالك بعد.</p> : (
                        <div className="mt-1 flex flex-wrap gap-2">
                          {detail.owners.map((owner) => (
                            <span key={owner.id} className="rounded-sm bg-blue-50 px-2 py-1 text-[11px]">{owner.fullName} — {statusLabel(owner.membershipStatus)}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </ResourceView>
            </Panel>
          ) : null}
        </div>
      ) : null}

      {section === 'subscriptions' ? (
        <div className="space-y-5">
          <Header
            title="الاشتراكات والباقات"
            subtitle="الباقات والاشتراكات تُدار من الخادم؛ لا توجد حالة دفع أو بوابة دفع في هذه المرحلة."
            action={canManageSubscriptions && canManagePlans ? <button type="button" className={buttonClass} onClick={() => openDialog({ kind: 'subscriptionCreate' })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> تعيين باقة</button> : null}
          />
          <Panel title="الباقات" subtitle="الميزات والحدود محفوظة في قاعدة البيانات.">
            {canViewPlans ? (
              <>
                <ResourceView state={plans.state} empty="لا توجد باقات بعد.">
                {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد باقات مطابقة للبحث." /> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-right text-xs">
                      <thead className="border-b border-blue-100 text-[11px] text-zinc-600">
                        <tr><th className="p-2">الباقة</th><th className="p-2">الدورة</th><th className="p-2">السعر</th><th className="p-2">الميزات والحدود</th><th className="p-2">الحالة</th><th className="p-2">إجراء</th></tr>
                      </thead>
                      <tbody>
                        {data.items.map((plan) => (
                          <tr key={plan.id} className="border-b border-blue-50">
                            <td className="p-2 font-semibold">{plan.name}<p dir="ltr" className="text-[10px] text-zinc-500">{plan.code}</p></td>
                            <td className="p-2">{plan.billingInterval === 'monthly' ? 'شهري' : 'سنوي'}</td>
                            <td className="p-2">{formatMoney(plan.priceMinor, plan.currencyCode)}</td>
                            <td className="p-2 text-[11px] text-zinc-600">
                              {plan.features.join('، ') || '—'}
                              {Object.keys(plan.limits).length ? ` — ${Object.entries(plan.limits).map(([key, value]) => `${key}: ${value}`).join('، ')}` : ''}
                            </td>
                            <td className="p-2"><StatusBadge value={plan.status} /></td>
                            <td className="p-2">
                              {canManagePlans && plan.status === 'active' ? (
                                <button type="button" className={secondaryButtonClass} onClick={() => openDialog({ kind: 'planArchive', plan })}>أرشفة</button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </ResourceView>
                <Pagination page={planPage} total={plans.state.data?.total ?? 0} pageSize={10} onChange={setPlanPage} />
              </>
            ) : <p className="text-xs text-zinc-600">لا تملك صلاحية عرض الباقات.</p>}
            {canManagePlans ? <button type="button" className={buttonClass + ' mt-3'} onClick={() => openDialog({ kind: 'planCreate' })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> باقة جديدة</button> : null}
          </Panel>

          <Panel title="اشتراكات العيادات" subtitle="الاشتراكات المنتهية تُعرض بشكل صريح، ولا تُحوّل إلى حالة مدفوعة.">
            {canViewSubscriptions ? (
              <>
                <div className="mb-3 flex flex-wrap gap-2">
                  <select aria-label="تصفية حالة الاشتراك" className={inputClass + ' w-auto'} value={subscriptionStatus} onChange={(event) => { setSubscriptionStatus(event.target.value); setSubscriptionPage(1) }}>
                    <option value="">كل الحالات</option>
                    <option value="trial">تجريبي</option>
                    <option value="active">نشط</option>
                    <option value="grace">فترة سماح</option>
                    <option value="suspended">موقوف</option>
                    <option value="expired">منتهي</option>
                    <option value="cancelled">ملغي</option>
                  </select>
                </div>
                <ResourceView state={subscriptions.state} empty="لا توجد اشتراكات بعد.">
                  {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد اشتراكات مطابقة للبحث." /> : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[760px] text-right text-xs">
                        <thead className="border-b border-blue-100 text-[11px] text-zinc-600">
                          <tr><th className="p-2">العيادة</th><th className="p-2">الباقة</th><th className="p-2">الحالة</th><th className="p-2">البداية</th><th className="p-2">الانتهاء</th><th className="p-2">الإجراءات</th></tr>
                        </thead>
                        <tbody>
                          {data.items.map((subscription) => (
                            <tr key={subscription.id} className="border-b border-blue-50">
                              <td className="p-2 text-right text-zinc-600">{subscription.tenantId.slice(0, 8)}</td>
                              <td className="p-2 font-semibold">{subscription.planName ?? '—'}</td>
                              <td className="p-2"><StatusBadge value={subscription.status} /></td>
                              <td className="p-2">{formatDate(subscription.startsAt)}</td>
                              <td className="p-2">{formatDate(subscription.expiresAt)}</td>
                              <td className="p-2">
                                <div className="flex flex-wrap gap-1">
                                  <button type="button" className={secondaryButtonClass} onClick={() => setHistoryTenantId(subscription.tenantId)}>السجل</button>
                                  {canManageSubscriptions && subscription.status !== 'cancelled' && subscription.status !== 'expired' ? (
                                    <button type="button" className={secondaryButtonClass} onClick={() => openDialog({ kind: 'subscriptionStatus', subscription, status: 'suspended' })}>إيقاف</button>
                                  ) : null}
                                  {canManageSubscriptions && ['suspended', 'grace'].includes(subscription.status) ? (
                                    <button type="button" className={buttonClass} onClick={() => openDialog({ kind: 'subscriptionStatus', subscription, status: 'active' })}>تفعيل</button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </ResourceView>
                <Pagination page={subscriptionPage} total={subscriptions.state.data?.total ?? 0} pageSize={10} onChange={setSubscriptionPage} />
              </>
            ) : <p className="text-xs text-zinc-600">لا تملك صلاحية عرض الاشتراكات.</p>}
          </Panel>

          {historyTenantId ? (
            <Panel title="سجل تغييرات الاشتراك" subtitle="سجل inert يُضاف إليه فقط ولا يمكن تعديله.">
              <ResourceView state={subscriptionHistory.state} empty="لا توجد تغييرات مسجلة لهذه العيادة.">
                {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد تغييرات مسجلة." /> : (
                  <div className="space-y-2">
                    {data.items.map((item) => (
                      <div key={item.id} className="rounded-md border border-blue-100 p-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{item.action}</span>
                          <span className="text-[10px] text-zinc-500">{formatDate(item.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-600">{statusLabel(item.fromStatus)} ← {statusLabel(item.toStatus)} — {item.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </ResourceView>
            </Panel>
          ) : null}
        </div>
      ) : null}

      {section === 'users' ? (
        <div className="space-y-5">
          <Header
            title="حسابات المنصة والعيادات"
            subtitle="عرض الحسابات المسموح بها فقط، بدون كلمات مرور أو أسرار مصادقة أو رموز جلسات."
            action={canManageTenants ? <button type="button" className={buttonClass} onClick={() => openDialog({ kind: 'ownerCreate' })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> مالك عيادة جديد</button> : null}
          />
          <Panel title="الحسابات" subtitle="يمكن إيقاف الحساب أو إعادة تفعيله مع إبطال الجلسات عند الإيقاف.">
            <div className="mb-3 flex flex-wrap gap-2">
              <select aria-label="تصفية نطاق الحساب" className={inputClass + ' w-auto'} value={userScope} onChange={(event) => { setUserScope(event.target.value as typeof userScope); setUsersPage(1) }}>
                <option value="all">كل الحسابات</option>
                <option value="platform">حسابات المنصة</option>
                <option value="tenant">حسابات العيادات</option>
              </select>
              <button type="button" className={secondaryButtonClass} onClick={() => openDialog({ kind: 'ownerActivate' })}>تفعيل حساب مالك عيادة</button>
            </div>
            {canViewUsers ? (
              <>
                <ResourceView state={users.state} empty="لا توجد حسابات بعد.">
                {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد حسابات مطابقة للبحث." /> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-right text-xs">
                      <thead className="border-b border-blue-100 text-[11px] text-zinc-600">
                        <tr><th className="p-2">الاسم</th><th className="p-2">الهوية</th><th className="p-2">النطاق</th><th className="p-2">الحالة</th><th className="p-2">MFA</th><th className="p-2">الإجراء</th></tr>
                      </thead>
                      <tbody>
                        {data.items.map((user) => (
                          <tr key={user.id} className="border-b border-blue-50">
                            <td className="p-2 font-semibold">{user.fullName}</td>
                            <td className="p-2 text-zinc-600" dir="ltr">{user.email ?? user.phone ?? '—'}</td>
                            <td className="p-2">{user.scope === 'platform' ? `منصة (${user.roleName ?? '—'})` : user.scope === 'tenant_staff' ? `عيادة (${user.tenantCount})` : 'غير معيّن'}</td>
                            <td className="p-2"><StatusBadge value={user.status} /></td>
                            <td className="p-2">{user.mfaEnabled ? 'مفعّل' : 'غير مفعّل'}</td>
                            <td className="p-2">
                              {canManageUsers && user.scope !== 'platform' ? (
                                user.status === 'suspended' ? (
                                  <button type="button" className={buttonClass} onClick={() => openDialog({ kind: 'userStatus', user, status: 'active' })}>تفعيل</button>
                                ) : (
                                  <button type="button" className={secondaryButtonClass} onClick={() => openDialog({ kind: 'userStatus', user, status: 'suspended' })}>إيقاف</button>
                                )
                              ) : <span className="text-[10px] text-zinc-500">محمي</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </ResourceView>
                <Pagination page={usersPage} total={users.state.data?.total ?? 0} pageSize={10} onChange={setUsersPage} />
              </>
            ) : <p className="text-xs text-zinc-600">لا تملك صلاحية عرض الحسابات.</p>}
          </Panel>
        </div>
      ) : null}

      {section === 'payments' ? (
        <div className="space-y-5">
          <Header
            title="الفوترة والمدفوعات"
            subtitle="فواتير محلية قابلة للتدقيق، وإيرادات بعد الاسترداد، ومهام اشتراك آمنة. لا توجد عملية دفع حقيقية قبل اختيار المزوّد."
          />
          {!canViewBilling ? (
            <Panel title="الوصول">
              <p className="text-xs text-zinc-600">لا تملك صلاحية عرض بيانات الفوترة.</p>
            </Panel>
          ) : (
            <>
              {billingSummary.state.data && !providerReady ? (
                <div
                  className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"
                  role="status"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    لم يتم اختيار مزوّد دفع بعد (D-19). الفواتير والإيرادات مؤكدة محلياً فقط، وبدء الدفع والاسترداد الفعلي
                    غير متاحين. لا تُحفظ أي بيانات بطاقة أو أسرار مزوّد.
                  </span>
                </div>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2">
                <Panel title="ملخص الفوترة" subtitle="حالة الاشتراك المرتبطة بنطاقك الحالي">
                  <ResourceView state={billingSummary.state} empty="لا يوجد ملخص متاح.">
                    {(data) => (
                      <div className="space-y-3 text-xs text-zinc-700">
                        <div className="flex items-center justify-between gap-2">
                          <span>الباقة</span>
                          <span className="font-semibold">{data.subscription?.planName ?? 'لا يوجد اشتراك'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span>حالة الاشتراك</span>
                          <StatusBadge value={data.subscription?.status} />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span>فواتير مستحقة</span>
                          <span className="font-semibold">{data.invoiceCounts.open}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span>فواتير مدفوعة</span>
                          <span className="font-semibold">{data.invoiceCounts.paid}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span>فواتير مستردة</span>
                          <span className="font-semibold">{data.invoiceCounts.refunded}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                          <span>المزوّد</span>
                          <span className="font-mono text-[11px]" dir="ltr">
                            {data.providerConfigured ? data.providerCode : 'not_configured'}
                          </span>
                        </div>
                      </div>
                    )}
                  </ResourceView>
                </Panel>

                <Panel title="الإيراد الصافي" subtitle="المبالغ المدفوعة بعد خصم الاستردادات الناجحة">
                  <ResourceView state={billingRevenue.state} empty="لا توجد إيرادات محصّلة ومؤكدة بعد.">
                    {(rows) => <BillingRevenueTable rows={rows} />}
                  </ResourceView>
                </Panel>
              </div>

              <Panel title="الفواتير" subtitle="سجل الفواتير وعمليات التحصيل المؤكدة فقط">
                <ResourceView state={billingInvoices.state} empty="لا توجد فواتير بعد.">
                  {(data) => <BillingInvoiceTable items={data.items} />}
                </ResourceView>
                <Pagination page={billingPage} total={billingInvoices.state.data?.total ?? 0} pageSize={10} onChange={setBillingPage} />
              </Panel>

              <div className="grid gap-4 md:grid-cols-2">
                <Panel title="إصدار فاتورة" subtitle="يُستخدم السعر والفترة من اشتراك العيادة؛ لا يُقبل مبلغ من الواجهة">
                  <div className="space-y-3">
                    <select
                      className={inputClass}
                      value={billingSubscriptionId}
                      onChange={(event) => setBillingSubscriptionId(event.target.value)}
                      aria-label="الاشتراك"
                    >
                      <option value="">اختر اشتراكاً</option>
                      {(subscriptions.state.data?.items ?? []).map((subscription) => (
                        <option key={subscription.id} value={subscription.id}>
                          {subscription.planName ?? subscription.id} — {statusLabel(subscription.status)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy || !canManageBilling || !billingSubscriptionId}
                      onClick={() => void runBillingAction('issue')}
                    >
                      إصدار فاتورة
                    </button>
                  </div>
                </Panel>

                <Panel title="طلب استرداد" subtitle="لا يُنفّذ إلا بعد تحقق المزوّد من العملية الأصلية">
                  <div className="space-y-3">
                    <select
                      className={inputClass}
                      value={refundInvoiceId}
                      onChange={(event) => setRefundInvoiceId(event.target.value)}
                      aria-label="الفاتورة"
                    >
                      <option value="">اختر فاتورة</option>
                      {(billingInvoices.state.data?.items ?? []).map((invoice) => (
                        <option key={invoice.id} value={invoice.id} dir="ltr">
                          {invoice.invoiceNo}
                        </option>
                      ))}
                    </select>
                    <input
                      className={inputClass}
                      type="number"
                      min={1}
                      value={refundAmount}
                      onChange={(event) => setRefundAmount(event.target.value)}
                      placeholder="المبلغ بالوحدات الصغرى"
                      aria-label="مبلغ الاسترداد"
                    />
                    <input
                      className={inputClass}
                      value={refundReason}
                      onChange={(event) => setRefundReason(event.target.value)}
                      placeholder="سبب الاسترداد (8 أحرف على الأقل)"
                      aria-label="سبب الاسترداد"
                    />
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy || !canManageBilling || !providerReady}
                      onClick={() => void runBillingAction('refund')}
                    >
                      تسجيل الاسترداد
                    </button>
                  </div>
                </Panel>
              </div>

              <Panel title="مهام الفوترة" subtitle="تشغيل صريح من مالك المنصة؛ لا توجد مهام تلقائية في الواجهة">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    disabled={busy || !canManageBilling}
                    onClick={() => void runBillingAction('expire')}
                  >
                    إنهاء الاشتراكات المتأخرة
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    disabled={busy || !canManageBilling}
                    onClick={() => void runBillingAction('renewals')}
                  >
                    إنشاء فواتير التجديد
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    disabled={busy || !canManageBilling}
                    onClick={() => void runBillingAction('notifications')}
                  >
                    فحص الإشعارات المعلّقة
                  </button>
                </div>
              </Panel>

              {billingActionError ? (
                <div className="rounded-md bg-rose-50 p-3 text-xs text-red-800" role="alert">
                  {billingActionError}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {section === 'audit' ? (
        <div className="space-y-5">
          <Header title="سجل عمليات المنصة" subtitle="سجل تدقيق للإجراءات الإدارية فقط؛ لا يحتوي بيانات سريرية أو أسرار مصادقة." />
          <Panel title="العمليات">
            {canViewAudit ? (
              <>
                <ResourceView state={audit.state} empty="لا توجد عمليات مسجلة بعد.">
                {(data) => data.items.length === 0 ? <EmptyTable message="لا توجد عمليات مطابقة للبحث." /> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-right text-xs">
                      <thead className="border-b border-blue-100 text-[11px] text-zinc-600">
                        <tr><th className="p-2">العملية</th><th className="p-2">الهدف</th><th className="p-2">المنفّذ</th><th className="p-2">السبب</th><th className="p-2">الوقت</th></tr>
                      </thead>
                      <tbody>
                        {data.items.map((entry: AuditEntry) => (
                          <tr key={entry.id} className="border-b border-blue-50">
                            <td className="p-2 font-semibold">{entry.action}</td>
                            <td className="p-2 text-zinc-600">{entry.targetType}{entry.targetId ? ` — ${entry.targetId.slice(0, 8)}` : ''}</td>
                            <td className="p-2">{entry.actorName}</td>
                            <td className="p-2 text-[11px] text-zinc-600">{entry.reason ?? '—'}</td>
                            <td className="p-2 text-[11px] text-zinc-600">{formatDate(entry.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </ResourceView>
                <Pagination page={auditPage} total={audit.state.data?.total ?? 0} pageSize={10} onChange={setAuditPage} />
              </>
            ) : <p className="text-xs text-zinc-600">لا تملك صلاحية عرض سجل العمليات.</p>}
          </Panel>
        </div>
      ) : null}

      {renderDialog()}
    </OwnerShell>
  )
}
