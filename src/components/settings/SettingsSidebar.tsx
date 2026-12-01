import {
  Building2,
  ChevronDown,
  ClipboardList,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Settings,
  UserRound,
  Users,
} from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

const navItems = [
  { label: 'لوحة تحكم الاستقبال', icon: LayoutDashboard, pad: 'pl-32' },
  { label: 'إدارة المرضى والمواعيد', icon: Users, pad: 'pl-32' },
  { label: 'لوحة الطبيب والمواعيد', icon: LayoutDashboard, pad: 'pl-32' },
  { label: 'سجل المرضى والملفات', icon: ClipboardList, pad: 'pl-32' },
  { label: 'الروشتات والأدوية', icon: FileText, pad: 'pl-36' },
  { label: 'المختبر والفحوصات', icon: FlaskConical, pad: 'pl-32' },
  { label: 'إعدادات العيادة', icon: Settings, pad: 'pl-40' },
]

type SettingsSidebarProps = {
  onAction: Announce
  onSelectItem?: (label: string) => void
  clinicName?: string
  branchLabel?: string
  clinicCode?: string
  userFullName?: string
  userRole?: string
}

export function SettingsSidebar({
  onAction,
  onSelectItem,
  clinicName = 'العيادة الحالية',
  branchLabel = '—',
  clinicCode = '—',
  userFullName = '—',
  userRole = '—',
}: SettingsSidebarProps) {
  return (
    <aside className="flex w-64 shrink-0 flex-col justify-between self-stretch bg-white shadow-[0px_1px_8px_0px_rgba(0,0,0,0.04)]">
      <div className="flex flex-col items-start self-stretch">
        <div className="flex flex-col items-start gap-2 self-stretch bg-blue-50 p-4">
          <div className="flex items-center gap-2 self-stretch pl-28">
            <div className="flex flex-col items-start">
              <p className="text-right text-base font-semibold leading-5 text-slate-900">عيادتي برو</p>
              <p className="text-right text-[10px] font-semibold leading-4 text-zinc-700">
                إدارة المراكز والعيادات
              </p>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-950">
              <Building2 className="h-3.5 w-3.5 text-white" aria-hidden="true" />
            </div>
          </div>

          <button
            type="button"
            onClick={() => onAction('سيتم تبديل المركز الطبي الحالي.')}
            className="inline-flex items-center justify-between self-stretch rounded-sm bg-white p-1"
          >
            <ChevronDown className="h-3.5 w-1.5 text-zinc-700" aria-hidden="true" />
            <span className="flex flex-col items-end overflow-hidden pr-1 text-right">
              <span className="text-xs font-semibold leading-4 text-slate-900">{clinicName}</span>
              <span className="text-[10px] font-semibold leading-4 text-emerald-700">{branchLabel}</span>
            </span>
          </button>
        </div>

        <nav className="flex flex-col gap-1 self-stretch p-3" aria-label="القوائم والعمليات">
          <p className="self-stretch px-2 text-right text-[10px] font-semibold leading-4 text-zinc-500">
            القوائم والعمليات
          </p>
          <div className="flex flex-col gap-0.5 self-stretch">
            {navItems.map(({ label, icon: Icon, pad }) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  onSelectItem?.(label)
                  onAction(label)
                }}
                className={`inline-flex items-center rounded-lg py-2 pr-3 text-right text-xs font-medium leading-4 text-zinc-700 hover:bg-blue-50 ${pad}`}
              >
                <span>{label}</span>
                <Icon className="sr-only" aria-hidden="true" />
              </button>
            ))}
          </div>
        </nav>
      </div>

      <div className="flex flex-col items-start gap-2 self-stretch bg-blue-50 p-3">
        <div className="flex items-center justify-between self-stretch rounded-sm bg-white p-1">
          <span className="rounded-xs bg-sky-100 px-1 py-0.5 text-center text-[10px] font-semibold leading-4 text-slate-900">
            EN / ع
          </span>
          <div className="flex items-center gap-1">
            <span className="font-mono text-xs font-bold leading-4 text-slate-900">{clinicCode}</span>
            <span className="text-[10px] font-semibold leading-4 text-zinc-500">معرف المركز:</span>
          </div>
        </div>

        <div className="inline-flex items-center justify-between self-stretch rounded-lg bg-white px-2 py-2">
          <div className="inline-flex flex-col items-center pb-1.5">
            <Settings className="h-3.5 w-3.5 text-zinc-700" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex flex-col items-start">
              <p className="self-stretch text-right text-xs font-medium leading-4 text-slate-900">{userFullName}</p>
              <p className="self-stretch text-right text-[10px] font-semibold leading-4 text-zinc-700">{userRole}</p>
            </div>
            <div className="relative inline-flex flex-col items-start">
              <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900">
                <UserRound className="h-3 w-3 text-white" aria-hidden="true" />
              </div>
              <span className="absolute right-[22px] top-[22px] h-2.5 w-2.5 rounded-xl bg-emerald-700 shadow-[0_0_0_2px_white]" />
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
