import { Building2, Mail, Phone, ShieldCheck } from 'lucide-react'
import type { Branch, ClinicSettings, Doctor } from '../../lib/clinicApi'
import type { ClinicSection } from './SettingsHeader'

export type ClinicStatusPanelsProps = {
  settings: ClinicSettings | null
  branches: Branch[]
  doctors: Doctor[]
  roleCount: number
  onSelect: (section: ClinicSection) => void
}

function PanelButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-sm bg-blue-50 px-3 py-1 text-center text-xs font-medium leading-4 text-slate-900"
    >
      {label}
    </button>
  )
}

function InfoRow({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="inline-flex w-full items-center justify-between rounded-sm bg-white p-1">
      <span className="text-right font-mono text-xs font-bold leading-4 text-slate-900">{value}</span>
      <span className="inline-flex items-center gap-1 text-right text-xs font-normal leading-4 text-zinc-700">
        {label}
        {icon}
      </span>
    </div>
  )
}

export function ClinicStatusPanels({ settings, branches, doctors, roleCount, onSelect }: ClinicStatusPanelsProps) {
  const contact = settings?.contact ?? null
  const activeDoctors = doctors.filter((doctor) => doctor.status === 'active')

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      <article className="flex min-w-0 flex-col justify-between items-start gap-3 rounded-lg bg-white p-4 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <div className="flex flex-col items-start gap-3 self-stretch">
          <div className="flex items-center justify-between self-stretch">
            <span className="rounded-xs bg-teal-200 px-1 py-0.5 text-right text-[10px] font-semibold leading-4 text-emerald-950">
              محفوظ في الخادم
            </span>
            <h2 className="text-right text-base font-semibold leading-6 text-slate-900">ملف المنشأة الحالي</h2>
          </div>
          <div className="inline-flex w-full items-center gap-3 self-stretch rounded-lg bg-blue-50 py-2 pl-3 pr-2">
            <div className="inline-flex flex-col items-start">
              <p className="self-stretch text-right text-base font-semibold leading-6 text-slate-900">
                {settings?.profile.displayName ?? 'لا توجد بيانات ملف'}
              </p>
              <p className="self-stretch text-right text-[10px] font-semibold leading-4 text-zinc-700">
                {settings?.profile.slug ?? '—'} · {settings?.profile.timezone ?? '—'}
              </p>
            </div>
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-sky-950">
              <Building2 className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
          </div>
          <div className="flex flex-col items-start gap-2 self-stretch">
            <InfoRow label="رقم الهاتف:" value={contact?.phone ?? '—'} icon={<Phone className="h-3.5 w-3.5" aria-hidden="true" />} />
            <InfoRow label="البريد الرسمي:" value={contact?.email ?? '—'} icon={<Mail className="h-3.5 w-3.5" aria-hidden="true" />} />
            <InfoRow
              label="المدينة:"
              value={contact?.city ?? '—'}
              icon={<Building2 className="h-3.5 w-3.5" aria-hidden="true" />}
            />
          </div>
        </div>
        <div className="w-full pt-3">
          <PanelButton label="تعديل بيانات المنشأة ومواعيد العمل" onClick={() => onSelect('settings')} />
        </div>
      </article>

      <article className="flex min-w-0 flex-col items-start gap-11 self-stretch rounded-lg bg-white p-4 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <div className="flex flex-col items-start gap-3 self-stretch">
          <div className="flex items-center justify-between self-stretch">
            <span className="text-right text-[10px] font-semibold leading-4 text-emerald-700">
              {branches.filter((branch) => branch.status === 'active').length} فرع نشط
            </span>
            <h2 className="text-right text-base font-semibold leading-6 text-slate-900">الفروع المسجلة</h2>
          </div>
          <div className="flex flex-col items-start gap-2 self-stretch">
            {branches.length === 0 ? (
              <p className="w-full rounded-lg bg-blue-50 p-3 text-right text-xs text-zinc-700">
                لا توجد فروع مسجلة لهذه العيادة.
              </p>
            ) : (
              branches.slice(0, 4).map((branch) => (
                <div key={branch.id} className="inline-flex w-full items-center justify-between rounded-lg bg-blue-50 p-2">
                  <span className="text-right text-[10px] font-bold leading-4 text-emerald-700">{branch.status}</span>
                  <div className="inline-flex flex-col items-start">
                    <span className="self-stretch text-right text-xs font-semibold leading-4 text-slate-900">
                      {branch.name}
                    </span>
                    <span className="self-stretch text-right font-mono text-[10px] font-semibold leading-4 text-zinc-700">
                      {branch.code ?? '—'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="w-full pt-3">
          <PanelButton label="إدارة الفروع والأقسام" onClick={() => onSelect('branches')} />
        </div>
      </article>

      <article className="flex min-w-0 flex-col items-start gap-4 self-stretch rounded-lg bg-white p-4 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <div className="flex flex-col items-start gap-3 self-stretch">
          <div className="flex items-center justify-between self-stretch">
            <span className="rounded-xs bg-sky-100 px-1 py-0.5 text-right font-mono text-[10px] font-semibold leading-4 text-zinc-700">
              {roleCount} دور
            </span>
            <h2 className="text-right text-base font-semibold leading-6 text-slate-900">الأطباء والصلاحيات</h2>
          </div>
          <div className="flex flex-col items-start gap-2 self-stretch">
            {activeDoctors.length === 0 ? (
              <p className="w-full rounded-lg bg-blue-50 p-3 text-right text-xs text-zinc-700">
                لا يوجد أطباء نشطون مسجلون.
              </p>
            ) : (
              activeDoctors.slice(0, 3).map((doctor) => (
                <div key={doctor.id} className="inline-flex w-full items-center justify-between rounded-lg bg-blue-50 p-2">
                  <span className="text-right text-[10px] font-bold leading-4 text-emerald-700">{doctor.status}</span>
                  <span className="text-right text-xs font-semibold leading-4 text-slate-900">{doctor.displayName}</span>
                </div>
              ))
            )}
            <div className="inline-flex w-full items-center justify-between rounded-lg bg-blue-50 p-2">
              <span className="text-right text-xs font-normal leading-5 text-slate-900">
                الصلاحيات denies by default وتُفرض على الخادم لكل طلب.
              </span>
              <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            </div>
          </div>
        </div>
        <div className="w-full pt-3">
          <PanelButton label="مراجعة الأطباء والأدوار" onClick={() => onSelect('roles')} />
        </div>
      </article>
    </div>
  )
}
