import { Building2, Plus, Save, Stethoscope, UserPlus } from 'lucide-react'
import type { Announce } from '../doctor/DashboardChrome'

export type ClinicSection =
  | 'overview'
  | 'settings'
  | 'branches'
  | 'departments'
  | 'staff'
  | 'doctors'
  | 'roles'
  | 'billing'
  | 'audit'

const tabs: Array<{ key: ClinicSection; label: string }> = [
  { key: 'overview', label: 'ملخص العيادة' },
  { key: 'settings', label: 'إعدادات ومواعيد العمل' },
  { key: 'branches', label: 'الفروع' },
  { key: 'departments', label: 'الأقسام' },
  { key: 'staff', label: 'الاستقبال والصلاحيات' },
  { key: 'doctors', label: 'الأطباء والكوادر' },
  { key: 'roles', label: 'الأدوار والصلاحيات' },
  { key: 'billing', label: 'الفوترة والاشتراك' },
  { key: 'audit', label: 'سجل التغييرات' },
]

const actionButtonClass =
  'inline-flex items-center gap-1 rounded-sm bg-white px-3 py-1 text-xs font-medium leading-4 text-slate-900 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]'

type SettingsHeaderProps = {
  active: ClinicSection
  onSelect: (section: ClinicSection) => void
  onAction: Announce
  clinicName?: string
  branchLabel?: string
  counts?: Partial<Record<ClinicSection, number>>
  canManageSettings?: boolean
  canManageStaff?: boolean
  canManageDoctors?: boolean
}

export function SettingsHeader({
  active,
  onSelect,
  onAction,
  clinicName,
  branchLabel,
  counts = {},
  canManageSettings = false,
  canManageStaff = false,
  canManageDoctors = false,
}: SettingsHeaderProps) {
  const select = (section: ClinicSection, label: string) => {
    onSelect(section)
    onAction(label)
  }

  return (
    <section className="flex w-full flex-col gap-3 bg-white px-4 py-3 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)] sm:px-6 lg:px-8 2xl:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {canManageSettings ? (
            <button
              type="button"
              onClick={() => select('settings', 'فتح إعدادات ومواعيد العمل')}
              className="inline-flex items-center gap-1 rounded-sm bg-sky-950 px-4 py-1 text-xs font-semibold leading-4 text-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
            >
              حفظ التغييرات
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
          {canManageSettings ? (
            <button type="button" onClick={() => select('branches', 'إضافة فرع جديد')} className={actionButtonClass}>
              إضافة فرع
              <Plus className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
            </button>
          ) : null}
          {canManageStaff ? (
            <button type="button" onClick={() => select('staff', 'دعوة موظف جديد')} className={actionButtonClass}>
              إضافة موظف
              <UserPlus className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
            </button>
          ) : null}
          {canManageDoctors ? (
            <button type="button" onClick={() => select('doctors', 'إضافة طبيب جديد')} className={actionButtonClass}>
              إضافة طبيب جديد
              <Stethoscope className="h-3 w-4 text-slate-900" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-col items-start gap-0.5">
          <div className="flex flex-wrap items-center justify-end gap-1 self-stretch">
            <span className="text-right text-[10px] font-semibold leading-4 text-slate-900">إدارة المنشأة والكوادر</span>
            <span className="text-right text-[10px] font-semibold leading-4 text-zinc-700">/</span>
            <span className="text-right text-[10px] font-semibold leading-4 text-zinc-700">إعدادات العيادة</span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 self-stretch">
            <span className="rounded-xs bg-blue-100 px-1 py-0.5 text-right text-[10px] font-semibold leading-4 text-slate-900">
              {branchLabel ?? 'لا يوجد فرع نشط'}
            </span>
            <h1 className="text-right text-2xl font-semibold leading-8 text-slate-900">
              {clinicName ?? 'إدارة العيادة وإعدادات المنشأة'}
            </h1>
            <Building2 className="h-5 w-5 text-sky-950" aria-hidden="true" />
          </div>
        </div>
      </div>

      <nav className="flex flex-wrap items-center gap-1 self-stretch" aria-label="تبويبات إعدادات العيادة">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            aria-current={active === tab.key ? 'page' : undefined}
            onClick={() => onSelect(tab.key)}
            className={`inline-flex items-center gap-1 rounded-sm px-3 py-1 text-xs font-medium leading-4 ${
              active === tab.key ? 'bg-sky-950 text-white' : 'text-zinc-700 hover:bg-blue-50'
            }`}
          >
            {counts[tab.key] !== undefined ? (
              <span
                className={`rounded-xl p-0.5 text-center font-mono text-[10px] font-semibold leading-4 ${
                  active === tab.key ? 'bg-white/10 text-white' : 'bg-blue-100 text-slate-900'
                }`}
              >
                {counts[tab.key]}
              </span>
            ) : null}
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>
    </section>
  )
}
