import type { ReactNode } from 'react'
import {
  Building2,
  ClipboardList,
  Layers3,
  LayoutDashboard,
  ReceiptText,
  Search,
  ShieldCheck,
  UsersRound,
} from 'lucide-react'

export type OwnerSection = 'overview' | 'clinics' | 'subscriptions' | 'users' | 'payments' | 'audit'

const navigation: Array<{
  id: OwnerSection
  label: string
  icon: typeof LayoutDashboard
}> = [
  { id: 'overview', label: 'لوحة مالك المنصة', icon: LayoutDashboard },
  { id: 'clinics', label: 'إدارة العيادات', icon: Building2 },
  { id: 'subscriptions', label: 'الاشتراكات والباقات', icon: Layers3 },
  { id: 'users', label: 'حسابات المنصة والعيادات', icon: UsersRound },
  { id: 'payments', label: 'الفوترة والمدفوعات', icon: ReceiptText },
  { id: 'audit', label: 'سجل العمليات', icon: ClipboardList },
]

type OwnerShellProps = {
  section: OwnerSection
  navigate: (section: OwnerSection) => void
  onAction: (message: string) => void
  query: string
  onQueryChange: (value: string) => void
  children: ReactNode
}

export function OwnerShell({
  section,
  navigate,
  onAction,
  query,
  onQueryChange,
  children,
}: OwnerShellProps) {
  return (
    <main dir="rtl" lang="ar" className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 bg-slate-50/90 px-4 shadow-[0px_1px_8px_0px_rgba(0,0,0,0.04)] backdrop-blur-xl sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="عيادتي برو"
                onClick={() => navigate('overview')}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white"
              >
                <Building2 className="h-3 w-3" aria-hidden="true" />
              </button>
              <span className="rounded-sm bg-teal-200 px-2 py-0.5 text-xs font-semibold leading-4 text-emerald-700">
                مدير المنصة
              </span>
            </div>

            <div className="relative w-full max-w-md">
              <input
                type="search"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                aria-label="البحث عن عيادة أو اشتراك"
                placeholder="البحث عن عيادة أو اشتراك..."
                className="h-9 w-full rounded-sm bg-white py-2 pl-9 pr-3 text-right text-xs font-normal leading-4 text-slate-900 outline-none placeholder:text-zinc-500 focus:ring-1 focus:ring-sky-950"
              />
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-700" aria-hidden="true" />
            </div>
          </header>

          <nav
            aria-label="أقسام مالك المنصة"
            className="sticky top-16 z-20 flex gap-2 overflow-x-auto border-b border-blue-100 bg-white px-4 py-2 lg:hidden"
          >
            {navigation.map((item) => (
              <NavButton
                key={item.id}
                {...item}
                active={section === item.id}
                compact
                onSelect={() => navigate(item.id)}
              />
            ))}
          </nav>

          <div className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 2xl:px-10">{children}</div>
        </div>

        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-blue-50 shadow-[0px_1px_8px_0px_rgba(0,0,0,0.04)] lg:flex">
          <div className="flex items-center justify-between gap-2 px-4 pb-6 pt-4">
            <div className="text-right">
              <p className="text-base font-semibold leading-5 text-slate-900">عيادتي برو</p>
              <p className="text-[10px] font-semibold leading-4 text-zinc-700">مالك المنصة</p>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-slate-900 text-white">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
          </div>

          <nav className="flex flex-1 flex-col gap-1 px-3" aria-label="القوائم والعمليات">
            <p className="px-2 text-right text-[10px] font-semibold leading-4 text-zinc-500">
              القوائم والعمليات
            </p>
            {navigation.map((item) => (
              <NavButton
                key={item.id}
                {...item}
                active={section === item.id}
                onSelect={() => {
                  navigate(item.id)
                  onAction(item.label)
                }}
              />
            ))}
          </nav>

          <div className="px-4 pb-6 pt-3 text-right text-[10px] font-semibold leading-4 text-zinc-500">
            صلاحيات كاملة على مستوى المنصة • جلسة مالك المنصة
          </div>
        </aside>
      </div>
    </main>
  )
}

function NavButton({
  label,
  icon: Icon,
  active,
  compact,
  onSelect,
}: {
  label: string
  icon: typeof LayoutDashboard
  active: boolean
  compact?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onSelect}
      className={`inline-flex items-center justify-between gap-2 rounded-sm text-right text-xs leading-5 transition-colors ${
        compact ? 'shrink-0 px-3 py-2' : 'w-full px-3 py-2'
      } ${
        active
          ? 'bg-sky-950 font-semibold text-white'
          : 'font-medium text-zinc-700 hover:bg-white hover:text-slate-900'
      }`}
    >
      <span>{label}</span>
      <Icon className={`h-4 w-4 ${active ? 'text-white' : 'text-zinc-700'}`} aria-hidden="true" />
    </button>
  )
}
