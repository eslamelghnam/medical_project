export type PlatformPermission =
  | 'manage_clinics'
  | 'manage_plans'
  | 'manage_subscriptions'
  | 'view_payments'

export type PlatformRole = 'owner' | 'clinic_staff' | 'doctor' | 'receptionist'

export type PlatformUser = {
  id: string
  name: string
  role: PlatformRole
  permissions: PlatformPermission[]
}

export type PlanDuration = 'شهري' | 'سنوي'

export type SubscriptionPlan = {
  id: string
  name: string
  duration: PlanDuration
  price: number
}

export type ClinicStatus = 'active' | 'expired' | 'suspended'

export type Clinic = {
  id: string
  name: string
  phone: string
  planId: string
  subscriptionEnd: string
  manuallyStopped: boolean
}

export type PaymentStatus = 'paid' | 'pending' | 'failed'

export type Payment = {
  id: string
  clinicId: string
  planId: string
  amount: number
  status: PaymentStatus
  date: string
}

export type AuditEntry = {
  id: string
  action: string
  target: string
  actor: string
  at: string
}

export type PlatformData = {
  clinics: Clinic[]
  plans: SubscriptionPlan[]
  payments: Payment[]
  auditLog: AuditEntry[]
}

export type PlatformStats = {
  revenue: number
  expired: number
  active: number
  suspended: number
  totalClinics: number
}

export const currentPlatformUser: PlatformUser = {
  id: 'OWNER-01',
  name: 'مدير المنصة',
  role: 'owner',
  permissions: ['manage_clinics', 'manage_plans', 'manage_subscriptions', 'view_payments'],
}

/**
 * Frontend authorization boundary for the demo data layer.
 * The API/server must repeat this check before returning or mutating any
 * platform-wide clinic, plan, subscription, or payment record.
 */
export function canManagePlatform(user: PlatformUser): boolean {
  return (
    user.role === 'owner' &&
    user.permissions.includes('manage_clinics') &&
    user.permissions.includes('manage_plans') &&
    user.permissions.includes('manage_subscriptions') &&
    user.permissions.includes('view_payments')
  )
}

const pad = (value: number) => String(value).padStart(2, '0')

export function formatDate(date: Date): string {
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`
}

function addDays(days: number): Date {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() + days)
  return date
}

const namedClinics: Array<Omit<Clinic, 'subscriptionEnd'> & { endOffset: number }> = [
  { id: 'CL-402', name: 'مجمع النخبة الطبي', phone: '0504118923', planId: 'PLAN-1', manuallyStopped: false, endOffset: 22 },
  { id: 'CL-118', name: 'عيادات الشفاء التخصصية', phone: '0552399104', planId: 'PLAN-2', manuallyStopped: false, endOffset: -180 },
  { id: 'CL-220', name: 'مركز الرعاية المتكاملة', phone: '0541103290', planId: 'PLAN-3', manuallyStopped: false, endOffset: 100 },
  { id: 'CL-331', name: 'عيادة الأمل لطب الأسرة', phone: '0567781294', planId: 'PLAN-2', manuallyStopped: true, endOffset: 60 },
  { id: 'CL-517', name: 'مستوصف السلام الطبي', phone: '0533319022', planId: 'PLAN-1', manuallyStopped: false, endOffset: 37 },
]

function buildClinics(): Clinic[] {
  const clinics: Clinic[] = namedClinics.map(({ endOffset, ...clinic }) => ({
    ...clinic,
    subscriptionEnd: formatDate(addDays(endOffset)),
  }))

  for (let index = 1; index <= 43; index += 1) {
    let manuallyStopped = false
    let endOffset = 30 + ((index * 7) % 300)

    if (index <= 6) {
      endOffset = -(10 + ((index * 13) % 250))
    } else if (index <= 8) {
      manuallyStopped = true
      endOffset = 45 + ((index * 5) % 120)
    }

    clinics.push({
      id: `CL-${600 + index}`,
      name: `مركز الطب الحديث ${index}`,
      phone: `05${String(10000000 + index * 137).slice(0, 8)}`,
      planId: index % 3 === 0 ? 'PLAN-3' : index % 3 === 1 ? 'PLAN-1' : 'PLAN-2',
      subscriptionEnd: formatDate(addDays(endOffset)),
      manuallyStopped,
    })
  }

  return clinics
}

const plans: SubscriptionPlan[] = [
  { id: 'PLAN-1', name: 'الباقة السنوية المتقدمة', duration: 'سنوي', price: 4800 },
  { id: 'PLAN-2', name: 'الباقة الشهرية الأساسية', duration: 'شهري', price: 650 },
  { id: 'PLAN-3', name: 'الباقة السنوية الشاملة', duration: 'سنوي', price: 6200 },
]

function buildPayments(): Payment[] {
  const base: Payment[] = [
    { id: 'PAY-1001', clinicId: 'CL-402', planId: 'PLAN-1', amount: 4800, status: 'paid', date: formatDate(addDays(-5)) },
    { id: 'PAY-1002', clinicId: 'CL-118', planId: 'PLAN-2', amount: 650, status: 'pending', date: formatDate(addDays(-12)) },
    { id: 'PAY-1003', clinicId: 'CL-220', planId: 'PLAN-3', amount: 6200, status: 'paid', date: formatDate(addDays(-20)) },
    { id: 'PAY-1004', clinicId: 'CL-517', planId: 'PLAN-1', amount: 4800, status: 'paid', date: formatDate(addDays(-31)) },
    { id: 'PAY-1005', clinicId: 'CL-331', planId: 'PLAN-2', amount: 650, status: 'failed', date: formatDate(addDays(-8)) },
  ]

  for (let index = 1; index <= 8; index += 1) {
    base.push({
      id: `PAY-${1100 + index}`,
      clinicId: `CL-${600 + index}`,
      planId: index % 3 === 0 ? 'PLAN-3' : index % 3 === 1 ? 'PLAN-1' : 'PLAN-2',
      amount: index % 3 === 0 ? 6200 : index % 3 === 1 ? 4800 : 650,
      status: index === 6 ? 'failed' : index === 4 ? 'pending' : 'paid',
      date: formatDate(addDays(-(index * 9 + 2))),
    })
  }

  return base
}

const initialAuditLog: AuditEntry[] = [
  {
    id: 'AUD-001',
    action: 'تفعيل العيادة',
    target: 'مجمع النخبة الطبي',
    actor: 'مدير المنصة',
    at: formatDate(addDays(-5)),
  },
]

const STORAGE_KEY = 'eyadaty.platform.demo.v1'

function getStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function readStoredData(): PlatformData | null {
  try {
    const raw = getStorage()?.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PlatformData
    if (
      !Array.isArray(parsed.clinics) ||
      !Array.isArray(parsed.plans) ||
      !Array.isArray(parsed.payments) ||
      !Array.isArray(parsed.auditLog)
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function persistData(data: PlatformData): void {
  try {
    getStorage()?.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Local persistence is best-effort in this demo data layer.
  }
}

export const demoPlatformData: PlatformData = readStoredData() ?? {
  clinics: buildClinics(),
  plans,
  payments: buildPayments(),
  auditLog: initialAuditLog,
}

export function loadPlatformData(user: PlatformUser): Promise<PlatformData> {
  if (!canManagePlatform(user)) {
    return Promise.reject(new Error('هذه الصفحة متاحة لحسابات مالك المنصة فقط.'))
  }

  return new Promise((resolve) => {
    window.setTimeout(() => resolve(demoPlatformData), 260)
  })
}

function parseDate(value: string): Date {
  const [year, month, day] = value.split('/').map(Number)
  return new Date(year, month - 1, day)
}

export function clinicStatus(clinic: Clinic, today: Date = new Date()): ClinicStatus {
  if (clinic.manuallyStopped) return 'suspended'
  return parseDate(clinic.subscriptionEnd) < today ? 'expired' : 'active'
}

export const statusLabels: Record<ClinicStatus, string> = {
  active: 'نشط',
  expired: 'منتهي',
  suspended: 'موقوف',
}

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  paid: 'مدفوع',
  pending: 'بانتظار التجديد',
  failed: 'فشل الدفع',
}

export function computePlatformStats(data: PlatformData, today: Date = new Date()): PlatformStats {
  const statuses = data.clinics.map((clinic) => clinicStatus(clinic, today))
  return {
    revenue: data.payments
      .filter((payment) => payment.status === 'paid')
      .reduce((total, payment) => total + payment.amount, 0),
    expired: statuses.filter((status) => status === 'expired').length,
    active: statuses.filter((status) => status === 'active').length,
    suspended: statuses.filter((status) => status === 'suspended').length,
    totalClinics: data.clinics.length,
  }
}

export function planName(data: PlatformData, planId: string): string {
  return data.plans.find((plan) => plan.id === planId)?.name ?? 'باقة غير معروفة'
}

export function clinicName(data: PlatformData, clinicId: string): string {
  return data.clinics.find((clinic) => clinic.id === clinicId)?.name ?? 'عيادة غير معروفة'
}

function appendAudit(data: PlatformData, action: string, target: string): AuditEntry[] {
  return [
    {
      id: `AUD-${String(data.auditLog.length + 1).padStart(3, '0')}`,
      action,
      target,
      actor: currentPlatformUser.name,
      at: formatDate(new Date()),
    },
    ...data.auditLog,
  ]
}

export function setClinicStopped(
  data: PlatformData,
  clinicId: string,
  stopped: boolean,
): PlatformData {
  const clinic = data.clinics.find((item) => item.id === clinicId)
  if (!clinic) throw new Error('لم يتم العثور على العيادة المطلوبة.')

  const next: PlatformData = {
    ...data,
    clinics: data.clinics.map((item) =>
      item.id === clinicId ? { ...item, manuallyStopped: stopped } : item,
    ),
    auditLog: appendAudit(data, stopped ? 'إيقاف العيادة' : 'تفعيل العيادة', clinic.name),
  }
  persistData(next)
  return next
}

export function createPlan(
  data: PlatformData,
  input: { name: string; duration: PlanDuration; price: number },
): PlatformData {
  const name = input.name.trim()
  if (!name) throw new Error('اسم الباقة مطلوب.')
  if (input.duration !== 'شهري' && input.duration !== 'سنوي') throw new Error('يرجى اختيار مدة الباقة.')
  if (!Number.isFinite(input.price) || input.price < 0) throw new Error('السعر يجب أن يكون رقماً صحيحاً غير سالب.')

  const duplicate = data.plans.some(
    (plan) => plan.name.trim().toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar'),
  )
  if (duplicate) throw new Error('توجد باقة بنفس الاسم بالفعل.')

  const next: PlatformData = {
    ...data,
    plans: [
      ...data.plans,
      { id: `PLAN-${data.plans.length + 1}`, name, duration: input.duration, price: input.price },
    ],
    auditLog: appendAudit(data, 'إضافة باقة اشتراك', name),
  }
  persistData(next)
  return next
}
