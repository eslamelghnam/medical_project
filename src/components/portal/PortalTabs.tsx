import {
  ClipboardList,
  FlaskConical,
  MessageCircle,
  Pill,
} from 'lucide-react'
import type { PortalSection } from './PortalHeader'

export type PortalTab = Extract<
  PortalSection,
  'overview' | 'prescriptions' | 'labs' | 'messages'
>

type PortalTabsProps = {
  active: PortalTab
  onChange: (tab: PortalTab) => void
  prescriptionCount: number
  labCount: number
}

export function PortalTabs({
  active,
  onChange,
  prescriptionCount,
  labCount,
}: PortalTabsProps) {
  const tabs: Array<{
    id: PortalTab
    label: string
    icon: typeof ClipboardList
    badge?: number
    tone?: string
  }> = [
    { id: 'overview', label: 'ملخص ملفي الطبي', icon: ClipboardList },
    {
      id: 'prescriptions',
      label: 'روشتاتي (موقعة)',
      icon: Pill,
      badge: prescriptionCount,
      tone: 'bg-teal-200 text-emerald-700',
    },
    {
      id: 'labs',
      label: 'نتائج التحاليل',
      icon: FlaskConical,
      badge: labCount,
      tone: 'bg-emerald-700 text-white',
    },
    { id: 'messages', label: 'اسأل طبيبك', icon: MessageCircle },
  ]

  return (
    <div className="w-full overflow-x-auto bg-blue-50">
      <div role="tablist" aria-label="تبويبات بوابة المريض" className="flex min-w-max items-center">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const isActive = active === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-3 text-xs font-medium leading-4 transition-colors ${
                isActive
                  ? 'rounded-t-sm bg-white font-semibold text-slate-900 shadow-sm'
                  : 'text-zinc-700 hover:bg-white/60'
              }`}
            >
              {tab.badge !== undefined && (
                <span
                  className={`flex h-5 min-w-5 items-center justify-center rounded-xl px-1 text-[10px] font-bold leading-4 ${
                    tab.tone ?? 'bg-blue-100 text-slate-900'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
              <span>{tab.label}</span>
              <Icon className={`h-4 w-4 ${isActive ? 'text-emerald-700' : 'text-zinc-700'}`} aria-hidden="true" />
            </button>
          )
        })}
      </div>
    </div>
  )
}
