export function ClinicLogo() {
  return (
    <header className="mb-6 flex w-full flex-col items-center">
      <div className="relative flex h-12 w-12 items-center justify-center rounded-lg bg-sky-950 shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]">
        <span className="h-5 w-5 bg-white" aria-hidden="true" />
        <span
          className="absolute -left-[2px] -top-[2px] h-2.5 w-2.5 rounded-xl bg-emerald-700 shadow-[0_0_0_2px_white]"
          aria-hidden="true"
        />
      </div>

      <div className="mt-3 flex items-center gap-1">
        <span className="rounded-[4px] bg-sky-100 px-1 py-0.5 font-mono text-[10px] font-bold leading-4 text-emerald-700">
          V3.2
        </span>
        <span className="text-lg font-bold leading-6 text-slate-900">عيادتي برو</span>
      </div>

      <p className="mt-1 text-center text-[10px] font-medium leading-4 text-zinc-700">
        نظام إدارة العيادات والمراكز الطبية الذكي
      </p>

      <div className="mt-3 w-full rounded-lg bg-blue-50 p-3">
        <p className="text-right text-base font-semibold leading-6 text-slate-900">
          مرحبًا بك في نظام إدارة العيادات
        </p>
        <p className="mt-[1.25px] text-right text-xs font-normal leading-5 text-zinc-700">
          قم بتسجيل الدخول للوصول إلى لوحة التحكم الخاصة بدورك (طبيب، استقبال، إدارة
          العيادة، أو مالك المنصة).
        </p>
      </div>
    </header>
  )
}
