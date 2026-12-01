import {
  Building2,
  CalendarDays,
  FileText,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react'
import type { PortalData } from '../../data/patientPortal'

export type PortalSection =
  | 'overview'
  | 'appointments'
  | 'prescriptions'
  | 'labs'
  | 'billing'
  | 'messages'

const navigation: Array<{
  id: PortalSection
  label: string
  icon: typeof LayoutDashboard
}> = [
  { id: 'overview', label: 'لوحة التحكم', icon: LayoutDashboard },
  { id: 'appointments', label: 'المواعيد والحجوزات', icon: CalendarDays },
  { id: 'prescriptions', label: 'الوصفات الطبية', icon: FileText },
  { id: 'labs', label: 'التقارير والتحاليل', icon: FlaskConical },
  { id: 'billing', label: 'الفواتير والتأمين', icon: ReceiptText },
]

type PortalHeaderProps = {
  data: PortalData
  active: PortalSection
  navigate: (section: PortalSection) => void
  onAccount: () => void
  onAction: (message: string) => void
  clinicName: string
}

export function PortalHeader({
  data,
  active,
  navigate,
  onAccount,
  onAction,
  clinicName,
}: PortalHeaderProps) {
  return (
    <header className="sticky top-0 z-30 w-full bg-white/90 shadow-[0px_1px_8px_0px_rgba(15,43,72,0.06)] backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('overview')}
            aria-label="لوحة التحكم"
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white"
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          </button>
          <div className="hidden text-right sm:block">
            <p className="text-xs font-semibold leading-4 text-slate-900">{data.patient.name}</p>
            <p className="font-mono text-xs font-medium leading-4 text-zinc-700">
              MRN: {data.patient.mrn.replace('MRN-', '')}
            </p>
          </div>
          <button
            type="button"
            onClick={onAccount}
            aria-label="حساب البوابة"
            className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2 py-1 text-xs font-semibold leading-4 text-slate-900 transition-colors hover:bg-sky-200 sm:px-3"
          >
            <span className="hidden sm:inline">حساب البوابة</span>
            <KeyRound className="h-3.5 w-2.5" aria-hidden="true" />
          </button>
        </div>

        <nav
          aria-label="التنقل الرئيسي في بوابة المريض"
          className="flex min-w-0 flex-1 items-center justify-center gap-1 overflow-x-auto"
        >
          {navigation.map((item) => {
            const Icon = item.icon
            const isActive = active === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  navigate(item.id)
                  if (item.id === 'billing') {
                    onAction('الفوترة الإلكترونية للبوابة ستُفعّل في مرحلة لاحقة.')
                  }
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium leading-4 transition-colors sm:px-3 ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-zinc-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${isActive ? 'text-white' : 'text-zinc-700'}`} aria-hidden="true" />
                <span className="hidden lg:inline">{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden text-left lg:block">
            <p className="text-base font-semibold leading-6 text-slate-900">{clinicName}</p>
            <p className="text-[10px] font-semibold leading-4 text-emerald-700">بوابة المريض الرقمية</p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 shadow-sm">
            <Building2 className="h-4 w-4 text-white" aria-hidden="true" />
          </div>
        </div>
      </div>
    </header>
  )
}
