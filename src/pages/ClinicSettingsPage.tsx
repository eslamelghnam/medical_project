import { useCallback, useEffect, useMemo, useState } from 'react'
import { queryFromHash, type Navigate } from '../appRoutes'
import { useAuth } from '../auth/useAuth'
import { ApiError } from '../lib/authApi'
import { billingApi, type BillingInvoice } from '../lib/billingApi'
import { usePlatformResource } from '../hooks/usePlatformResource'
import {
  clinicApi,
  type Branch,
  type ClinicListParams,
  type ClinicSettings,
  type Department,
  type Doctor,
  type StaffDetail,
  type StaffMember,
  type TenantAudit,
  type UpdateSettingsInput,
  type TenantPermission,
  type TenantRole,
} from '../lib/clinicApi'
import { AppShell } from '../components/layout/AppShell'
import { ClinicKpis } from '../components/settings/ClinicKpis'
import { ClinicStatusPanels } from '../components/settings/ClinicStatusPanels'
import { SettingsHeader, type ClinicSection } from '../components/settings/SettingsHeader'

const SECTIONS: ClinicSection[] = [
  'overview',
  'settings',
  'branches',
  'departments',
  'staff',
  'doctors',
  'roles',
  'billing',
  'audit',
]

const STAFF_ROLES = ['doctor', 'receptionist', 'nurse', 'accountant'] as const
const ALL_STAFF_ROLES = ['tenant_owner', ...STAFF_ROLES] as const

function sectionFromHash(): ClinicSection {
  const requested = queryFromHash().section as ClinicSection
  return SECTIONS.includes(requested) ? requested : 'overview'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'حدث خطأ غير متوقع.'
}

function settledValue<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === 'fulfilled' ? result.value : null
}

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg bg-white p-4 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
      <div className="mb-3 flex flex-col gap-1">
        <h2 className="text-right text-sm font-semibold leading-5 text-slate-900">{title}</h2>
        {description ? <p className="text-right text-xs leading-5 text-zinc-700">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  error,
  textarea = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  type?: string
  error?: string[]
  textarea?: boolean
}) {
  const shared =
    'w-full rounded-sm border border-blue-100 bg-white px-2 py-1 text-right text-xs leading-5 text-slate-900 outline-none focus:border-sky-950'
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-right text-[10px] font-semibold leading-4 text-zinc-700">{label}</span>
      {textarea ? (
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={3}
          className={shared}
          dir="ltr"
        />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className={shared}
          dir={type === 'email' || type === 'number' ? 'ltr' : undefined}
        />
      )}
      {error?.length ? <span className="text-right text-[10px] text-red-700">{error.join('، ')}</span> : null}
    </label>
  )
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-right text-[10px] font-semibold leading-4 text-zinc-700">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-sm border border-blue-100 bg-white px-2 py-1 text-right text-xs leading-5 text-slate-900 outline-none focus:border-sky-950"
      >
        <option value="">—</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function Empty({ label }: { label: string }) {
  return <p className="rounded-sm bg-blue-50 p-3 text-right text-xs leading-5 text-zinc-700">{label}</p>
}

function SubmitButton({ label, busy }: { label: string; busy: boolean }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="inline-flex items-center rounded-sm bg-sky-950 px-4 py-1 text-xs font-semibold leading-4 text-white disabled:opacity-60"
    >
      {busy ? 'جارٍ الحفظ...' : label}
    </button>
  )
}

type ConfirmState = {
  title: string
  description: string
  confirmLabel: string
  action: (reason: string) => Promise<void>
}

type ClinicSettingsPageProps = {
  navigate?: Navigate
}

export function ClinicSettingsPage({ navigate }: ClinicSettingsPageProps) {
  const { me } = useAuth()
  const permissions = useMemo(() => me?.permissions?.tenantPermissions ?? [], [me])
  const can = useCallback((permission: string) => permissions.includes(permission), [permissions])

  const canViewSettings = can('tenant.settings.view')
  const canManageSettings = can('tenant.settings.manage')
  const canViewStaff = can('tenant.staff.view')
  const canManageStaff = can('tenant.staff.manage')
  const canViewDoctors = can('tenant.doctors.view')
  const canManageDoctors = can('tenant.doctors.manage')
  const canViewAudit = can('tenant.audit.view')
  const canViewBilling = can('tenant.billing.view') || can('tenant.invoices.view')
  const canManageBilling =
    can('tenant.billing.manage') || can('tenant.invoices.manage') || can('tenant.payments.manage')

  const [section, setSection] = useState<ClinicSection>(sectionFromHash)
  const [settings, setSettings] = useState<ClinicSettings | null>(null)
  const [branches, setBranches] = useState<Branch[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [roles, setRoles] = useState<TenantRole[]>([])
  const [permissionCodes, setPermissionCodes] = useState<TenantPermission[]>([])
  const [audit, setAudit] = useState<TenantAudit[]>([])
  const [staffDetail, setStaffDetail] = useState<StaffDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const [activationToken, setActivationToken] = useState<string | null>(null)
  const [listSearch, setListSearch] = useState('')
  const [staffRole, setStaffRole] = useState('')
  const [confirmation, setConfirmation] = useState<ConfirmState | null>(null)
  const [confirmReason, setConfirmReason] = useState('')
  const [editingBranch, setEditingBranch] = useState<string | null>(null)
  const [editingDepartment, setEditingDepartment] = useState<string | null>(null)
  const [editingDoctor, setEditingDoctor] = useState<string | null>(null)
  const [editingStaff, setEditingStaff] = useState<string | null>(null)

  const [profileForm, setProfileForm] = useState({
    displayName: '',
    email: '',
    phone: '',
    city: '',
    addressLine1: '',
    brandColor: '',
    hoursJson: '[]',
    preferencesJson: '{}',
    reason: '',
  })
  const [branchForm, setBranchForm] = useState({ name: '', code: '', address: '', phone: '', reason: '' })
  const [departmentForm, setDepartmentForm] = useState({ name: '', branchId: '', description: '', reason: '' })
  const [inviteForm, setInviteForm] = useState({
    fullName: '',
    email: '',
    role: 'receptionist',
    branchId: '',
    departmentId: '',
    jobTitle: '',
    reason: '',
  })
  const [staffForm, setStaffForm] = useState({ role: '', branchId: '', departmentId: '', jobTitle: '', reason: '' })
  const [doctorForm, setDoctorForm] = useState({
    displayName: '',
    userId: '',
    licenseNumber: '',
    branchId: '',
    departmentId: '',
    status: 'active',
    reason: '',
  })
  const [overrideForm, setOverrideForm] = useState({
    membershipId: '',
    permissionCode: '',
    effect: 'grant',
    reason: '',
  })
  const [billingError, setBillingError] = useState('')

  const billingSummary = usePlatformResource(() => billingApi.summary(), 'tenant-billing-summary', canViewBilling)
  const billingInvoices = usePlatformResource(
    () => billingApi.listInvoices({ pageSize: 10 }),
    'tenant-billing-invoices',
    canViewBilling,
  )
  const providerReady = billingSummary.state.data?.providerConfigured === true

  useEffect(() => {
    const onHashChange = () => setSection(sectionFromHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const params = { pageSize: 100, search: listSearch || undefined }
    try {
      const [settingsResult, branchesResult, departmentsResult, staffResult, doctorsResult, rolesResult, permissionsResult, auditResult] =
        await Promise.allSettled([
          clinicApi.getSettings(),
          clinicApi.listBranches(params),
          clinicApi.listDepartments(params),
          clinicApi.listStaff({ ...params, role: (staffRole || undefined) as ClinicListParams['role'] }),
          clinicApi.listDoctors(params),
          clinicApi.listRoles(),
          clinicApi.listPermissions(),
          clinicApi.listAudit(params),
        ])
      const loadedSettings = settledValue(settingsResult)
      setSettings(loadedSettings)
      if (loadedSettings) {
        setProfileForm((current) => ({
          ...current,
          displayName: current.displayName || loadedSettings.profile.displayName,
          email: current.email || loadedSettings.contact?.email || '',
          phone: current.phone || loadedSettings.contact?.phone || '',
          city: current.city || loadedSettings.contact?.city || '',
          addressLine1: current.addressLine1 || loadedSettings.contact?.addressLine1 || '',
          brandColor: current.brandColor || loadedSettings.branding.brandColor || '',
          hoursJson:
            current.hoursJson === '[]' ? JSON.stringify(loadedSettings.workingHours, null, 2) : current.hoursJson,
          preferencesJson:
            current.preferencesJson === '{}'
              ? JSON.stringify(loadedSettings.preferences ?? {}, null, 2)
              : current.preferencesJson,
        }))
      }
      setBranches(settledValue(branchesResult)?.items ?? [])
      setDepartments(settledValue(departmentsResult)?.items ?? [])
      setStaff(settledValue(staffResult)?.items ?? [])
      setDoctors(settledValue(doctorsResult)?.items ?? [])
      setRoles(settledValue(rolesResult) ?? [])
      setPermissionCodes(settledValue(permissionsResult) ?? [])
      setAudit(settledValue(auditResult)?.items ?? [])

      const unexpectedFailure = [
        settingsResult,
        branchesResult,
        departmentsResult,
        staffResult,
        doctorsResult,
        rolesResult,
        permissionsResult,
        auditResult,
      ].find(
        (result) =>
          result.status === 'rejected' &&
          !(result.reason instanceof ApiError && (result.reason.status === 403 || result.reason.status === 401)),
      )
      if (unexpectedFailure?.status === 'rejected') setError(errorMessage(unexpectedFailure.reason))
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [listSearch, staffRole])

  useEffect(() => {
    void Promise.resolve().then(() => load())
  }, [load])

  const loadStaffDetail = async (membershipId: string) => {
    if (!membershipId) {
      setStaffDetail(null)
      return
    }
    try {
      setStaffDetail(await clinicApi.getStaff(membershipId))
    } catch {
      setStaffDetail(null)
    }
  }

  const selectSection = (next: ClinicSection) => {
    setSection(next)
    navigate?.('settings', { section: next })
  }

  const announce: (message: string) => void = (message) => setAnnouncement(message)

  const run = async (work: () => Promise<unknown>, success: string): Promise<boolean> => {
    setBusy(true)
    setFieldErrors({})
    try {
      await work()
      setAnnouncement(success)
      await load()
      return true
    } catch (actionError) {
      if (actionError instanceof ApiError) {
        setFieldErrors(actionError.fieldErrors)
        setAnnouncement(actionError.message)
      } else {
        setAnnouncement(errorMessage(actionError))
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  const checkoutInvoice = async (invoice: BillingInvoice) => {
    setBusy(true)
    setBillingError('')
    try {
      const result = await billingApi.checkout(invoice.id, window.location.href, window.location.href)
      billingInvoices.reload()
      billingSummary.reload()
      if (result.checkoutUrl) {
        window.location.assign(result.checkoutUrl)
        return
      }
      setAnnouncement('لم يُرجع المزوّد رابط دفع صالحاً؛ لم يتم تحصيل أي مبلغ.')
    } catch (actionError) {
      const message = actionError instanceof ApiError ? actionError.message : errorMessage(actionError)
      setBillingError(message)
      setAnnouncement(message)
    } finally {
      setBusy(false)
    }
  }

  const requireReason = (reason: string): boolean => {
    if (reason.trim().length >= 8) return true
    setAnnouncement('يجب إدخال سبب واضح من 8 أحرف على الأقل.')
    return false
  }

  const openConfirmation = (state: ConfirmState) => {
    setConfirmation(state)
    setConfirmReason('')
  }

  const branchOptions = branches
    .filter((branch) => branch.status === 'active')
    .map((branch) => ({ value: branch.id, label: branch.name }))
  const departmentOptions = departments
    .filter((department) => department.status === 'active')
    .map((department) => ({ value: department.id, label: department.name }))
  const staffOptions = staff.map((member) => ({ value: member.membershipId, label: member.fullName }))
  const doctorUserOptions = staff
    .filter((member) => member.status === 'active')
    .map((member) => ({ value: member.userId, label: member.fullName }))
  const permissionOptions = permissionCodes.map((item) => ({ value: item.code, label: item.code }))

  const renderDenied = (permission: string) => (
    <Empty label={`لا تملك الصلاحية المطلوبة (${permission}) لعرض هذا القسم.`} />
  )

  const profileSection = () => (
    <Card title="بيانات المنشأة وإعدادات العمل" description="تُحفظ الحقول المسموح فقط؛ بيانات المنصة و حالة الاشتراك لا تُعدّل من هنا.">
      {!canViewSettings ? (
        renderDenied('tenant.settings.view')
      ) : (
        <form
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!requireReason(profileForm.reason)) return
            let workingHours: unknown
            let preferences: unknown
            try {
              workingHours = JSON.parse(profileForm.hoursJson)
              preferences = JSON.parse(profileForm.preferencesJson)
            } catch {
              setAnnouncement('صيغة ساعات العمل أو التفضيلات غير صالحة (JSON).')
              return
            }
            if (!Array.isArray(workingHours)) {
              setAnnouncement('ساعات العمل يجب أن تكون قائمة JSON.')
              return
            }
            const payload: UpdateSettingsInput = { reason: profileForm.reason }
            if (profileForm.displayName.trim()) payload.displayName = profileForm.displayName.trim()
            const contact: Record<string, string> = {}
            if (profileForm.email.trim()) contact.email = profileForm.email.trim()
            if (profileForm.phone.trim()) contact.phone = profileForm.phone.trim()
            if (profileForm.city.trim()) contact.city = profileForm.city.trim()
            if (profileForm.addressLine1.trim()) contact.addressLine1 = profileForm.addressLine1.trim()
            if (profileForm.brandColor.trim()) contact.brandColor = profileForm.brandColor.trim()
            if (Object.keys(contact).length > 0) payload.contact = contact
            payload.workingHours = workingHours as ClinicSettings['workingHours']
            payload.preferences = preferences as Record<string, unknown>
            void run(() => clinicApi.updateSettings(payload), 'تم حفظ إعدادات العيادة.')
          }}
        >
          <Field label="اسم العيادة" value={profileForm.displayName} onChange={(value) => setProfileForm({ ...profileForm, displayName: value })} error={fieldErrors.displayName} />
          <Field label="البريد الرسمي" type="email" value={profileForm.email} onChange={(value) => setProfileForm({ ...profileForm, email: value })} error={fieldErrors.email} />
          <Field label="الهاتف" value={profileForm.phone} onChange={(value) => setProfileForm({ ...profileForm, phone: value })} error={fieldErrors.phone} />
          <Field label="المدينة" value={profileForm.city} onChange={(value) => setProfileForm({ ...profileForm, city: value })} />
          <Field label="العنوان" value={profileForm.addressLine1} onChange={(value) => setProfileForm({ ...profileForm, addressLine1: value })} />
          <Field label="لون العلامة" value={profileForm.brandColor} onChange={(value) => setProfileForm({ ...profileForm, brandColor: value })} />
          <Field label="ساعات العمل (JSON)" value={profileForm.hoursJson} onChange={(value) => setProfileForm({ ...profileForm, hoursJson: value })} textarea />
          <Field label="التفضيلات (JSON)" value={profileForm.preferencesJson} onChange={(value) => setProfileForm({ ...profileForm, preferencesJson: value })} textarea />
          <Field label="سبب التعديل" value={profileForm.reason} onChange={(value) => setProfileForm({ ...profileForm, reason: value })} error={fieldErrors.reason} />
          <div className="flex items-end">
            {canManageSettings ? <SubmitButton label="حفظ البيانات" busy={busy} /> : <span className="text-xs text-zinc-700">للقراءة فقط</span>}
          </div>
        </form>
      )}
    </Card>
  )

  const branchesSection = () => (
    <div className="flex flex-col gap-4">
      {canManageSettings ? (
        <Card title={editingBranch ? 'تعديل الفرع' : 'إضافة فرع'} description="المعرّف فريد داخل العيادة، والفرع الرئيسي محمي من الإيقاف.">
          <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3" onSubmit={(event) => {
            event.preventDefault()
            if (!requireReason(branchForm.reason)) return
            const work = editingBranch
              ? () => clinicApi.updateBranch(editingBranch, { name: branchForm.name, code: branchForm.code, address: branchForm.address, phone: branchForm.phone, reason: branchForm.reason })
              : () => clinicApi.createBranch({ name: branchForm.name, code: branchForm.code, address: branchForm.address, phone: branchForm.phone, reason: branchForm.reason })
            void run(work, editingBranch ? 'تم تعديل الفرع.' : 'تم إنشاء الفرع.').then((ok) => {
              if (ok) {
                setBranchForm({ name: '', code: '', address: '', phone: '', reason: '' })
                setEditingBranch(null)
              }
            })
          }}>
            <Field label="اسم الفرع" value={branchForm.name} onChange={(value) => setBranchForm({ ...branchForm, name: value })} error={fieldErrors.name} />
            <Field label="معرّف الفرع" value={branchForm.code} onChange={(value) => setBranchForm({ ...branchForm, code: value })} error={fieldErrors.code} />
            <Field label="العنوان" value={branchForm.address} onChange={(value) => setBranchForm({ ...branchForm, address: value })} />
            <Field label="الهاتف" value={branchForm.phone} onChange={(value) => setBranchForm({ ...branchForm, phone: value })} />
            <Field label="السبب" value={branchForm.reason} onChange={(value) => setBranchForm({ ...branchForm, reason: value })} error={fieldErrors.reason} />
            <div className="flex items-end gap-2">
              <SubmitButton label={editingBranch ? 'حفظ التعديل' : 'إنشاء الفرع'} busy={busy} />
              {editingBranch ? <button type="button" onClick={() => setEditingBranch(null)} className="text-xs text-zinc-700">إلغاء</button> : null}
            </div>
          </form>
        </Card>
      ) : null}
      <Card title="الفروع" description="البحث يطبّق على الخادم ضمن نطاق العيادة الحالية فقط.">
        {!canViewSettings ? (
          renderDenied('tenant.settings.view')
        ) : branches.length === 0 ? (
          <Empty label="لا توجد فروع مطابقة." />
        ) : (
          <div className="flex flex-col gap-2">
            {branches.map((branch) => (
              <div key={branch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-blue-50 p-2">
                <div className="flex flex-col items-start">
                  <span className="text-xs font-semibold text-slate-900">{branch.name}</span>
                  <span className="font-mono text-[10px] text-zinc-700">{branch.code ?? '—'} · {branch.status}</span>
                </div>
                {canManageSettings ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="text-xs text-sky-950 underline"
                      onClick={() => {
                        setEditingBranch(branch.id)
                        setBranchForm({ name: branch.name, code: branch.code ?? '', address: branch.address ?? '', phone: branch.phone ?? '', reason: '' })
                      }}
                    >
                      تعديل
                    </button>
                    {!branch.isMain ? (
                      <button
                        type="button"
                        className="text-xs text-red-700 underline"
                        onClick={() =>
                          openConfirmation({
                            title: branch.status === 'active' ? 'إيقاف الفرع' : 'تفعيل الفرع',
                            description: `سيتم تغيير حالة الفرع ${branch.name}.`,
                            confirmLabel: 'تأكيد',
                            action: async (reason) => {
                              const ok = await run(
                                () => clinicApi.changeBranchStatus(branch.id, branch.status === 'active' ? 'closed' : 'active', reason),
                                'تم تحديث حالة الفرع.',
                              )
                              if (ok) setConfirmation(null)
                            },
                          })
                        }
                      >
                        {branch.status === 'active' ? 'إيقاف' : 'تفعيل'}
                      </button>
                    ) : (
                      <span className="text-[10px] text-emerald-700">الفرع الرئيسي</span>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )

  const departmentsSection = () => (
    <div className="flex flex-col gap-4">
      {canManageSettings ? (
        <Card title={editingDepartment ? 'تعديل القسم' : 'إضافة قسم'} description="يرتبط القسم بفرع نشط ولا يُحذف عند الإيقاف.">
          <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3" onSubmit={(event) => {
            event.preventDefault()
            if (!requireReason(departmentForm.reason)) return
            const work = editingDepartment
              ? () => clinicApi.updateDepartment(editingDepartment, { name: departmentForm.name, branchId: departmentForm.branchId || undefined, description: departmentForm.description, reason: departmentForm.reason })
              : () => clinicApi.createDepartment({ name: departmentForm.name, branchId: departmentForm.branchId || undefined, description: departmentForm.description, reason: departmentForm.reason })
            void run(work, editingDepartment ? 'تم تعديل القسم.' : 'تم إنشاء القسم.').then((ok) => {
              if (ok) {
                setDepartmentForm({ name: '', branchId: '', description: '', reason: '' })
                setEditingDepartment(null)
              }
            })
          }}>
            <Field label="اسم القسم" value={departmentForm.name} onChange={(value) => setDepartmentForm({ ...departmentForm, name: value })} error={fieldErrors.name} />
            <SelectField label="الفرع" value={departmentForm.branchId} onChange={(value) => setDepartmentForm({ ...departmentForm, branchId: value })} options={branchOptions} />
            <Field label="الوصف" value={departmentForm.description} onChange={(value) => setDepartmentForm({ ...departmentForm, description: value })} />
            <Field label="السبب" value={departmentForm.reason} onChange={(value) => setDepartmentForm({ ...departmentForm, reason: value })} error={fieldErrors.reason} />
            <div className="flex items-end gap-2">
              <SubmitButton label={editingDepartment ? 'حفظ التعديل' : 'إنشاء القسم'} busy={busy} />
              {editingDepartment ? <button type="button" onClick={() => setEditingDepartment(null)} className="text-xs text-zinc-700">إلغاء</button> : null}
            </div>
          </form>
        </Card>
      ) : null}
      <Card title="الأقسام">
        {!canViewSettings ? (
          renderDenied('tenant.settings.view')
        ) : departments.length === 0 ? (
          <Empty label="لا توجد أقسام مطابقة." />
        ) : (
          <div className="flex flex-col gap-2">
            {departments.map((department) => (
              <div key={department.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-blue-50 p-2">
                <div className="flex flex-col items-start">
                  <span className="text-xs font-semibold text-slate-900">{department.name}</span>
                  <span className="text-[10px] text-zinc-700">{department.branchName ?? 'بدون فرع'} · {department.status}</span>
                </div>
                {canManageSettings ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="text-xs text-sky-950 underline"
                      onClick={() => {
                        setEditingDepartment(department.id)
                        setDepartmentForm({ name: department.name, branchId: department.branchId ?? '', description: department.description ?? '', reason: '' })
                      }}
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      className="text-xs text-red-700 underline"
                      onClick={() =>
                        openConfirmation({
                          title: department.status === 'active' ? 'إيقاف القسم' : 'تفعيل القسم',
                          description: `سيتم تغيير حالة ${department.name} مع بقاء المراجع التاريخية.`,
                          confirmLabel: 'تأكيد',
                          action: async (reason) => {
                            const ok = await run(
                              () => clinicApi.changeDepartmentStatus(department.id, department.status === 'active' ? 'closed' : 'active', reason),
                              'تم تحديث حالة القسم.',
                            )
                            if (ok) setConfirmation(null)
                          },
                        })
                      }
                    >
                      {department.status === 'active' ? 'إيقاف' : 'تفعيل'}
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )

  const staffSection = () => (
    <div className="flex flex-col gap-4">
      {canManageStaff ? (
        <>
          <Card title={editingStaff ? 'تعديل عضوية الموظف' : 'دعوة موظف جديد'} description="يُعرض رمز التفعيل مرة واحدة فقط ولا يُحفظ ككلمة مرور مؤقتة.">
            {editingStaff ? (
              <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3" onSubmit={(event) => {
                event.preventDefault()
                if (!requireReason(staffForm.reason)) return
                void run(
                  () =>
                    clinicApi.updateStaff(editingStaff, {
                      role: (staffForm.role || undefined) as (typeof ALL_STAFF_ROLES)[number] | undefined,
                      branchId: staffForm.branchId || null,
                      departmentId: staffForm.departmentId || null,
                      jobTitle: staffForm.jobTitle || null,
                      reason: staffForm.reason,
                    }),
                  'تم تعديل عضوية الموظف.',
                ).then((ok) => {
                  if (ok) {
                    setEditingStaff(null)
                    setStaffForm({ role: '', branchId: '', departmentId: '', jobTitle: '', reason: '' })
                  }
                })
              }}>
                <SelectField label="الدور" value={staffForm.role} onChange={(value) => setStaffForm({ ...staffForm, role: value })} options={ALL_STAFF_ROLES.map((role) => ({ value: role, label: role }))} />
                <SelectField label="الفرع" value={staffForm.branchId} onChange={(value) => setStaffForm({ ...staffForm, branchId: value })} options={branchOptions} />
                <SelectField label="القسم" value={staffForm.departmentId} onChange={(value) => setStaffForm({ ...staffForm, departmentId: value })} options={departmentOptions} />
                <Field label="المسمى الوظيفي" value={staffForm.jobTitle} onChange={(value) => setStaffForm({ ...staffForm, jobTitle: value })} />
                <Field label="السبب" value={staffForm.reason} onChange={(value) => setStaffForm({ ...staffForm, reason: value })} error={fieldErrors.reason} />
                <div className="flex items-end gap-2">
                  <SubmitButton label="حفظ التعديل" busy={busy} />
                  <button type="button" onClick={() => setEditingStaff(null)} className="text-xs text-zinc-700">إلغاء</button>
                </div>
              </form>
            ) : (
              <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3" onSubmit={async (event) => {
                event.preventDefault()
                if (!requireReason(inviteForm.reason)) return
                setBusy(true)
                setFieldErrors({})
                setActivationToken(null)
                try {
                  const invitation = await clinicApi.inviteStaff({
                    fullName: inviteForm.fullName,
                    email: inviteForm.email,
                    role: inviteForm.role as (typeof STAFF_ROLES)[number],
                    branchId: inviteForm.branchId || undefined,
                    departmentId: inviteForm.departmentId || undefined,
                    jobTitle: inviteForm.jobTitle || undefined,
                    reason: inviteForm.reason,
                  })
                  setActivationToken(invitation.activationToken)
                  setAnnouncement('تم إرسال الدعوة. انسخ رمز التفعيل الآن فلن يظهر مرة أخرى.')
                  setInviteForm({ fullName: '', email: '', role: 'receptionist', branchId: '', departmentId: '', jobTitle: '', reason: '' })
                  await load()
                } catch (inviteError) {
                  if (inviteError instanceof ApiError) {
                    setFieldErrors(inviteError.fieldErrors)
                    setAnnouncement(inviteError.message)
                  } else {
                    setAnnouncement(errorMessage(inviteError))
                  }
                } finally {
                  setBusy(false)
                }
              }}>
                <Field label="الاسم الكامل" value={inviteForm.fullName} onChange={(value) => setInviteForm({ ...inviteForm, fullName: value })} error={fieldErrors.fullName} />
                <Field label="البريد الإلكتروني" type="email" value={inviteForm.email} onChange={(value) => setInviteForm({ ...inviteForm, email: value })} error={fieldErrors.email} />
                <SelectField label="الدور" value={inviteForm.role} onChange={(value) => setInviteForm({ ...inviteForm, role: value })} options={STAFF_ROLES.map((role) => ({ value: role, label: role }))} />
                <SelectField label="الفرع" value={inviteForm.branchId} onChange={(value) => setInviteForm({ ...inviteForm, branchId: value })} options={branchOptions} />
                <SelectField label="القسم" value={inviteForm.departmentId} onChange={(value) => setInviteForm({ ...inviteForm, departmentId: value })} options={departmentOptions} />
                <Field label="المسمى الوظيفي" value={inviteForm.jobTitle} onChange={(value) => setInviteForm({ ...inviteForm, jobTitle: value })} />
                <Field label="السبب" value={inviteForm.reason} onChange={(value) => setInviteForm({ ...inviteForm, reason: value })} error={fieldErrors.reason} />
                <div className="flex items-end">
                  <SubmitButton label="إرسال الدعوة" busy={busy} />
                </div>
              </form>
            )}
            {activationToken ? (
              <div role="alert" className="mt-3 rounded-sm border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-right text-xs font-semibold text-emerald-950">رمز التفعيل لمرة واحدة (لا يُحفظ ككلمة مرور):</p>
                <textarea readOnly value={activationToken} dir="ltr" className="mt-2 w-full rounded-sm bg-white p-2 font-mono text-xs" />
              </div>
            ) : null}
          </Card>
        </>
      ) : null}
      <Card title="الكوادر" description="قائمة صفحة من الخادم مع فلترة بالدور والبحث.">
        {!canViewStaff ? (
          renderDenied('tenant.staff.view')
        ) : staff.length === 0 ? (
          <Empty label="لا يوجد موظفون مطابقون." />
        ) : (
          <div className="flex flex-col gap-2">
            {staff.map((member) => (
              <div key={member.membershipId} className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-blue-50 p-2">
                <div className="flex flex-col items-start">
                  <span className="text-xs font-semibold text-slate-900">{member.fullName}</span>
                  <span className="text-[10px] text-zinc-700">{member.email ?? '—'} · {member.role} · {member.status}</span>
                </div>
                {canManageStaff ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="text-xs text-sky-950 underline"
                      onClick={() => {
                        setEditingStaff(member.membershipId)
                        setStaffForm({ role: member.role, branchId: member.branchId ?? '', departmentId: member.departmentId ?? '', jobTitle: member.jobTitle ?? '', reason: '' })
                      }}
                    >
                      تعديل
                    </button>
                    {member.status !== 'invited' && member.status !== 'revoked' ? (
                      <>
                        <button
                          type="button"
                          className="text-xs text-red-700 underline"
                          onClick={() =>
                            openConfirmation({
                              title: member.status === 'active' ? 'إيقاف الموظف' : 'تفعيل الموظف',
                              description: `سيتم تغيير حالة ${member.fullName} داخل هذه العيادة.`,
                              confirmLabel: 'تأكيد',
                              action: async (reason) => {
                                const ok = await run(
                                  () => clinicApi.changeStaffStatus(member.membershipId, member.status === 'active' ? 'suspended' : 'active', reason),
                                  'تم تحديث حالة الموظف.',
                                )
                                if (ok) setConfirmation(null)
                              },
                            })
                          }
                        >
                          {member.status === 'active' ? 'إيقاف' : 'تفعيل'}
                        </button>
                        <button
                          type="button"
                          className="text-xs text-red-700 underline"
                          onClick={() =>
                            openConfirmation({
                              title: 'سحب صلاحية العيادة',
                              description: `سيتم إلغاء وصول ${member.fullName} لهذه العيادة.`,
                              confirmLabel: 'سحب الوصول',
                              action: async (reason) => {
                                const ok = await run(() => clinicApi.revokeStaff(member.membershipId, reason), 'تم سحب صلاحية الموظف.')
                                if (ok) setConfirmation(null)
                              },
                            })
                          }
                        >
                          سحب الوصول
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )

  const doctorsSection = () => (
    <div className="flex flex-col gap-4">
      {canManageDoctors ? (
        <Card title={editingDoctor ? 'تعديل ملف الطبيب' : 'إضافة طبيب'} description="بيانات الطبيب داخل العيادة فقط، بلا سجلات طبية أو وصفات.">
          <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3" onSubmit={(event) => {
            event.preventDefault()
            if (!requireReason(doctorForm.reason)) return
            const payload = {
              displayName: doctorForm.displayName,
              userId: doctorForm.userId || undefined,
              licenseNumber: doctorForm.licenseNumber || undefined,
              branchId: doctorForm.branchId || undefined,
              departmentId: doctorForm.departmentId || undefined,
              status: doctorForm.status as 'active' | 'inactive',
              reason: doctorForm.reason,
            }
            const work = editingDoctor ? () => clinicApi.updateDoctor(editingDoctor, payload) : () => clinicApi.createDoctor(payload)
            void run(work, editingDoctor ? 'تم تعديل ملف الطبيب.' : 'تم إضافة الطبيب.').then((ok) => {
              if (ok) {
                setDoctorForm({ displayName: '', userId: '', licenseNumber: '', branchId: '', departmentId: '', status: 'active', reason: '' })
                setEditingDoctor(null)
              }
            })
          }}>
            <Field label="اسم الطبيب" value={doctorForm.displayName} onChange={(value) => setDoctorForm({ ...doctorForm, displayName: value })} error={fieldErrors.displayName} />
            <SelectField label="ربط المستخدم (اختياري)" value={doctorForm.userId} onChange={(value) => setDoctorForm({ ...doctorForm, userId: value })} options={doctorUserOptions} />
            <Field label="رقم الترخيص" value={doctorForm.licenseNumber} onChange={(value) => setDoctorForm({ ...doctorForm, licenseNumber: value })} error={fieldErrors.licenseNumber} />
            <SelectField label="الفرع" value={doctorForm.branchId} onChange={(value) => setDoctorForm({ ...doctorForm, branchId: value })} options={branchOptions} />
            <SelectField label="القسم" value={doctorForm.departmentId} onChange={(value) => setDoctorForm({ ...doctorForm, departmentId: value })} options={departmentOptions} />
            <SelectField label="الحالة" value={doctorForm.status} onChange={(value) => setDoctorForm({ ...doctorForm, status: value })} options={[{ value: 'active', label: 'نشط' }, { value: 'inactive', label: 'غير نشط' }]} />
            <Field label="السبب" value={doctorForm.reason} onChange={(value) => setDoctorForm({ ...doctorForm, reason: value })} error={fieldErrors.reason} />
            <div className="flex items-end gap-2">
              <SubmitButton label={editingDoctor ? 'حفظ التعديل' : 'إضافة الطبيب'} busy={busy} />
              {editingDoctor ? <button type="button" onClick={() => setEditingDoctor(null)} className="text-xs text-zinc-700">إلغاء</button> : null}
            </div>
          </form>
        </Card>
      ) : null}
      <Card title="سجل الأطباء">
        {!canViewDoctors ? (
          renderDenied('tenant.doctors.view')
        ) : doctors.length === 0 ? (
          <Empty label="لا يوجد أطباء مطابقون." />
        ) : (
          <div className="flex flex-col gap-2">
            {doctors.map((doctor) => (
              <div key={doctor.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-blue-50 p-2">
                <div className="flex flex-col items-start">
                  <span className="text-xs font-semibold text-slate-900">{doctor.displayName}</span>
                  <span className="font-mono text-[10px] text-zinc-700">{doctor.licenseNumber ?? '—'} · {doctor.status}</span>
                </div>
                {canManageDoctors ? (
                  <button
                    type="button"
                    className="text-xs text-sky-950 underline"
                    onClick={() => {
                      setEditingDoctor(doctor.id)
                      setDoctorForm({ displayName: doctor.displayName, userId: doctor.userId ?? '', licenseNumber: doctor.licenseNumber ?? '', branchId: doctor.branchId ?? '', departmentId: doctor.departmentId ?? '', status: doctor.status === 'active' ? 'active' : 'inactive', reason: '' })
                    }}
                  >
                    تعديل
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )

  const rolesSection = () => (
    <div className="flex flex-col gap-4">
      <Card title="الأدوار والصلاحيات" description="الأدوار نظامية ولا يمكن تعديلها؛ التجاوزات تمنح فقط صلاحية يملكها المُمنح.">
        {!canViewStaff ? (
          renderDenied('tenant.staff.view')
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="text-right text-xs font-semibold text-slate-900">الأدوار النظامية</h3>
              {roles.length === 0 ? <Empty label="لا توجد أدوار." /> : roles.map((role) => (
                <div key={role.id} className="rounded-sm bg-blue-50 p-2">
                  <p className="text-right text-xs font-semibold text-slate-900">{role.name}</p>
                  <p className="mt-1 text-right font-mono text-[10px] leading-4 text-zinc-700">{role.permissions.join(' · ') || 'لا صلاحيات'}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-3">
              {canManageStaff ? (
                <form className="grid grid-cols-1 gap-2 sm:grid-cols-2" onSubmit={(event) => {
                  event.preventDefault()
                  if (!requireReason(overrideForm.reason)) return
                  void run(
                    () => clinicApi.setPermissionOverride(overrideForm.membershipId, { permissionCode: overrideForm.permissionCode, effect: overrideForm.effect as 'grant' | 'deny', reason: overrideForm.reason }),
                    'تم تحديث صلاحية الموظف.',
                  ).then((ok) => {
                    if (ok) setOverrideForm({ ...overrideForm, reason: '' })
                  })
                }}>
                  <SelectField
                    label="الموظف"
                    value={overrideForm.membershipId}
                    onChange={(value) => {
                      setOverrideForm({ ...overrideForm, membershipId: value })
                      void loadStaffDetail(value)
                    }}
                    options={staffOptions}
                  />
                  <SelectField label="الصلاحية" value={overrideForm.permissionCode} onChange={(value) => setOverrideForm({ ...overrideForm, permissionCode: value })} options={permissionOptions} />
                  <SelectField label="التأثير" value={overrideForm.effect} onChange={(value) => setOverrideForm({ ...overrideForm, effect: value })} options={[{ value: 'grant', label: 'منح' }, { value: 'deny', label: 'منع' }]} />
                  <Field label="السبب" value={overrideForm.reason} onChange={(value) => setOverrideForm({ ...overrideForm, reason: value })} error={fieldErrors.reason} />
                  <div className="sm:col-span-2">
                    <SubmitButton label="حفظ الصلاحية" busy={busy} />
                  </div>
                </form>
              ) : null}
              <div>
                <h3 className="mb-2 text-right text-xs font-semibold text-slate-900">تجاوزات الموظف المحدد</h3>
                {!staffDetail || staffDetail.permissionOverrides.length === 0 ? (
                  <Empty label="لا توجد تجاوزات صلاحية لهذا الموظف." />
                ) : (
                  <div className="flex flex-col gap-1">
                    {staffDetail.permissionOverrides.map((item) => (
                      <div key={item.permissionCode} className="flex items-center justify-between rounded-sm bg-blue-50 p-2">
                        <span className="font-mono text-[10px] text-zinc-700">{item.permissionCode} · {item.effect}</span>
                        {canManageStaff ? (
                          <button
                            type="button"
                            className="text-xs text-red-700 underline"
                            onClick={() =>
                              openConfirmation({
                                title: 'إزالة تجاوز الصلاحية',
                                description: `سيتم حذف تجاوز ${item.permissionCode}.`,
                                confirmLabel: 'إزالة',
                                action: async (reason) => {
                                  const ok = await run(
                                    () => clinicApi.removePermissionOverride(staffDetail.membershipId, item.permissionCode, reason),
                                    'تم إزالة تجاوز الصلاحية.',
                                  )
                                  if (ok) setConfirmation(null)
                                },
                              })
                            }
                          >
                            إزالة
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  )

  const billingSection = () => {
    if (!canViewBilling) return renderDenied('tenant.billing.view')
    const money = (minor: number, currency: string) =>
      `${new Intl.NumberFormat('en-US').format(minor / 100)} ${currency}`
    const summary = billingSummary.state.data
    const invoices = billingInvoices.state.data?.items ?? []
    return (
      <div className="flex flex-col gap-4">
        {providerReady ? (
          <div className="rounded-sm border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            المزوّد مفعّل. يمكنك متابعة الفواتير المستحقة عبر رابط الدفع الذي يولّده الخادم فقط.
          </div>
        ) : (
          <div className="rounded-sm border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900" role="status">
            لم يتم اختيار مزوّد دفع بعد (D-19). يمكنك مراجعة فواتيرك واشتراكك فقط؛ لا يمكن بدء دفع فعلي أو إدخال بيانات
            بطاقة. لا تُخزّن أي أسرار مزوّد في المتصفح.
          </div>
        )}

        <Card title="الاشتراك الحالي" description="الحالة والفترة والسعر من سجل الاشتراك على الخادم.">
          {billingSummary.state.status === 'loading' ? (
            <Empty label="جارٍ تحميل الملخص..." />
          ) : billingSummary.state.status === 'error' ? (
            <div className="rounded-sm bg-rose-50 p-3 text-xs text-red-800" role="alert">
              {billingSummary.state.error}
            </div>
          ) : !summary ? (
            <Empty label="لا يوجد اشتراك مرتبط بهذه العيادة." />
          ) : (
            <div className="grid gap-2 text-xs text-zinc-700 sm:grid-cols-2">
              <div>الباقة: <span className="font-semibold">{summary.subscription?.planName ?? '—'}</span></div>
              <div>الحالة: <span className="font-semibold">{summary.subscription?.status ?? '—'}</span></div>
              <div>السعر: <span dir="ltr">{summary.subscription ? money(summary.subscription.priceMinor, summary.subscription.currencyCode) : '—'}</span></div>
              <div>الفترة: <span dir="ltr">{summary.subscription?.startsAt ?? '—'} — {summary.subscription?.expiresAt ?? '—'}</span></div>
              <div>فواتير مستحقة: <span className="font-semibold">{summary.invoiceCounts.open}</span></div>
              <div>فواتير مدفوعة: <span className="font-semibold">{summary.invoiceCounts.paid}</span></div>
            </div>
          )}
        </Card>

        <Card title="الفواتير" description="الفواتير الصادرة عن الخادم؛ لا يمكن تعديل المبالغ من هذه الواجهة.">
          {billingInvoices.state.status === 'loading' ? (
            <Empty label="جارٍ تحميل الفواتير..." />
          ) : billingInvoices.state.status === 'error' ? (
            <div className="rounded-sm bg-rose-50 p-3 text-xs text-red-800" role="alert">
              {billingInvoices.state.error}
            </div>
          ) : invoices.length === 0 ? (
            <Empty label="لا توجد فواتير لهذه العيادة." />
          ) : (
            <div className="flex flex-col gap-2">
              {invoices.map((invoice) => (
                <div
                  key={invoice.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-blue-50 p-2 text-xs"
                >
                  <span className="font-mono text-[10px]" dir="ltr">{invoice.invoiceNo}</span>
                  <span dir="ltr">{money(invoice.amountMinor, invoice.currencyCode)}</span>
                  <span>{invoice.status}</span>
                  <span>{new Date(invoice.issuedAt).toLocaleDateString('ar-EG')}</span>
                  {canManageBilling && invoice.status === 'open' ? (
                    <button
                      type="button"
                      className="rounded-sm bg-sky-950 px-2 py-1 text-[11px] text-white disabled:opacity-50"
                      disabled={busy || !providerReady}
                      onClick={() => void checkoutInvoice(invoice)}
                    >
                      متابعة الدفع
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Card>

        {billingError ? (
          <div className="rounded-sm bg-rose-50 p-3 text-xs text-red-800" role="alert">
            {billingError}
          </div>
        ) : null}
      </div>
    )
  }

  const auditSection = () => (
    <Card title="سجل تغييرات العيادة" description="سجلات مكتوبة على الخادم ضمن نطاق العيادة الحالية فقط.">
      {!canViewAudit ? (
        renderDenied('tenant.audit.view')
      ) : audit.length === 0 ? (
        <Empty label="لا توجد سجلات مطابقة." />
      ) : (
        <div className="flex flex-col gap-1">
          {audit.map((entry) => (
            <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-blue-50 p-2">
              <span className="font-mono text-[10px] text-zinc-700">{entry.action} · {entry.entityType}</span>
              <span className="text-[10px] text-zinc-700">{entry.actorName ?? 'النظام'} · {entry.createdAt}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )

  const counts: Partial<Record<ClinicSection, number>> = {
    branches: branches.length,
    departments: departments.length,
    staff: staff.length,
    doctors: doctors.length,
  }

  const overview = (
    <div className="flex flex-col gap-4">
      <ClinicKpis
        branches={branches.length}
        activeBranches={branches.filter((branch) => branch.status === 'active').length}
        departments={departments.length}
        staff={staff.length}
        doctors={doctors.length}
        loading={loading}
      />
      <ClinicStatusPanels
        settings={settings}
        branches={branches}
        doctors={doctors}
        roleCount={roles.length}
        onSelect={selectSection}
      />
    </div>
  )

  const renderSection = () => {
    switch (section) {
      case 'settings':
        return profileSection()
      case 'branches':
        return branchesSection()
      case 'departments':
        return departmentsSection()
      case 'staff':
        return staffSection()
      case 'doctors':
        return doctorsSection()
      case 'roles':
        return rolesSection()
      case 'billing':
        return billingSection()
      case 'audit':
        return auditSection()
      default:
        return overview
    }
  }

  return (
    <AppShell
      active="settings"
      navigate={(route) => navigate?.(route)}
      onAction={announce}
      breadcrumb="إدارة العيادة والمراكز"
      contentClassName="bg-slate-50"
      clinicName={settings?.profile.displayName}
      branchLabel={branches.find((branch) => branch.isMain)?.name ?? branches[0]?.name}
      clinicCode={settings?.profile.slug}
      userFullName={me?.user.fullName}
      userRole={me?.memberships.find((membership) => membership.tenantId === me.activeTenantId)?.roleName}
    >
      <SettingsHeader
        active={section}
        onSelect={selectSection}
        onAction={announce}
        clinicName={settings?.profile.displayName}
        branchLabel={branches.find((branch) => branch.isMain)?.name ?? branches[0]?.name}
        counts={counts}
        canManageSettings={canManageSettings}
        canManageStaff={canManageStaff}
        canManageDoctors={canManageDoctors}
      />

      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs text-zinc-700">
            بحث الخادم
            <input
              value={listSearch}
              onChange={(event) => setListSearch(event.target.value)}
              placeholder="ابحث بالاسم أو الرخصة أو البريد"
              className="w-56 rounded-sm border border-blue-100 bg-white px-2 py-1 text-xs"
            />
          </label>
          {section === 'staff' ? (
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              الدور
              <select
                value={staffRole}
                onChange={(event) => setStaffRole(event.target.value)}
                className="rounded-sm border border-blue-100 bg-white px-2 py-1 text-xs"
              >
                <option value="">الكل</option>
                {ALL_STAFF_ROLES.map((role) => (
                  <option key={role} value={role}>{role}</option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-sm bg-white px-3 py-1 text-xs font-medium text-slate-900 shadow-sm"
          >
            تحديث البيانات
          </button>
        </div>

        {loading ? <p role="status">جارٍ تحميل البيانات من الخادم...</p> : null}
        {error ? (
          <div role="alert" className="rounded-sm bg-red-50 p-3 text-xs text-red-800">
            <p>تعذر تحميل بيانات العيادة: {error}</p>
            <button type="button" onClick={() => void load()} className="mt-2 underline">إعادة المحاولة</button>
          </div>
        ) : null}

        {!loading && !error ? renderSection() : null}

        {announcement ? (
          <p role="status" className="rounded-sm bg-teal-50 p-2 text-xs text-emerald-900">
            {announcement}
          </p>
        ) : null}
        <div role="status" aria-live="polite" className="sr-only">
          {announcement}
        </div>
      </div>

      {confirmation ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div role="dialog" aria-modal="true" aria-label={confirmation.title} className="w-full max-w-md rounded-lg bg-white p-4 shadow-xl">
            <h2 className="text-right text-sm font-semibold text-slate-900">{confirmation.title}</h2>
            <p className="mt-2 text-right text-xs leading-5 text-zinc-700">{confirmation.description}</p>
            <label className="mt-3 flex flex-col gap-1">
              <span className="text-right text-[10px] font-semibold text-zinc-700">السبب (8 أحرف على الأقل)</span>
              <input
                value={confirmReason}
                onChange={(event) => setConfirmReason(event.target.value)}
                className="rounded-sm border border-blue-100 px-2 py-1 text-xs"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmation(null)} className="rounded-sm px-3 py-1 text-xs text-zinc-700">
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy || confirmReason.trim().length < 8}
                onClick={() => void confirmation.action(confirmReason.trim())}
                className="rounded-sm bg-red-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
              >
                {confirmation.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  )
}
