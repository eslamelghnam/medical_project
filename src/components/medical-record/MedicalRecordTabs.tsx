import { recordTabs, type RecordTab } from './recordTabs'

export function MedicalRecordTabs({
  active,
  onChange,
}: {
  active: RecordTab
  onChange: (tab: RecordTab) => void
}) {
  return (
    <nav
      aria-label="أقسام السجل الطبي"
      className="flex w-full gap-2 overflow-x-auto rounded-lg bg-white p-2 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]"
    >
      {recordTabs.map(({ id, label, icon: Icon }) => {
        const isActive = id === active
        return (
          <button
            key={id}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onChange(id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-right text-xs font-semibold leading-4 transition-colors ${
              isActive ? 'bg-sky-950 text-white' : 'bg-blue-50 text-zinc-700 hover:bg-blue-100'
            }`}
          >
            <span>{label}</span>
            <Icon className={`h-4 w-4 ${isActive ? 'text-white' : 'text-zinc-700'}`} aria-hidden="true" />
          </button>
        )
      })}
    </nav>
  )
}
