import { useState, type FormEvent } from 'react'
import { Building2, ShieldCheck, Stethoscope, Users } from 'lucide-react'
import { ClinicLogo } from '../components/ClinicLogo'
import { LoginForm } from '../components/LoginForm'
import { ApiError } from '../lib/authApi'
import { platformApi } from '../lib/platformApi'
import type { Me } from '../auth/types'

type LoginPageProps = {
  onLogin?: (me: Me) => void
}

function OwnerActivationForm() {
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await platformApi.activateOwner(token.trim(), password)
      setToken('')
      setPassword('')
      setNotice('تم تفعيل الحساب. يمكنك تسجيل الدخول بكلمة المرور الجديدة.')
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'تعذر تفعيل الحساب. تحقق من رمز التفعيل وحاول مرة أخرى.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="mt-4 rounded-lg border border-blue-100 p-3 text-right">
      <summary className="cursor-pointer text-xs font-semibold text-sky-900">تفعيل حساب مالك عيادة</summary>
      <p className="mt-2 text-[11px] leading-5 text-zinc-600">
        أدخل رمز التفعيل لمرة واحدة الذي تسلّمته من مالك المنصة، ثم اختر كلمة مرور جديدة.
        لا يُنشأ أي حساب عبر التسجيل العام.
      </p>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <label htmlFor="owner-activation-token" className="block text-[11px] font-semibold text-slate-900">
          رمز التفعيل
        </label>
        <textarea
          id="owner-activation-token"
          dir="ltr"
          rows={2}
          value={token}
          onChange={(event) => setToken(event.target.value)}
          className="h-auto w-full rounded-sm border border-blue-100 bg-white px-3 py-2 text-right font-mono text-[11px] outline-none focus:ring-1 focus:ring-sky-950"
        />
        <label htmlFor="owner-activation-password" className="block text-[11px] font-semibold text-slate-900">
          كلمة المرور الجديدة
        </label>
        <input
          id="owner-activation-password"
          type="password"
          dir="ltr"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="h-9 w-full rounded-sm border border-blue-100 bg-white px-3 text-[12px] outline-none focus:ring-1 focus:ring-sky-950"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-9 items-center justify-center rounded-sm bg-sky-950 px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? 'جارٍ التفعيل...' : 'تفعيل الحساب'}
        </button>
        {notice ? <p role="status" className="text-[11px] font-medium text-emerald-700">{notice}</p> : null}
        {error ? <p role="alert" className="text-[11px] font-medium text-rose-600">{error}</p> : null}
      </form>
    </details>
  )
}

export function LoginPage({ onLogin }: LoginPageProps) {
  const [registrationNotice, setRegistrationNotice] = useState<string | null>(null)

  return (
    <main dir="rtl" lang="ar" className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <div className="mx-auto grid min-h-screen w-full max-w-7xl grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(420px,520px)]">
        <section className="hidden flex-col justify-between bg-sky-950 p-8 text-white lg:flex xl:p-12">
          <div className="flex items-center justify-between">
            <div className="text-right">
              <p className="text-2xl font-bold leading-8">عيادتي برو</p>
              <p className="mt-0.5 text-xs font-medium leading-4 text-blue-100">
                إدارة المراكز والعيادات
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10">
              <Building2 className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
          </div>

          <div className="max-w-xl">
            <h1 className="text-right text-3xl font-bold leading-tight xl:text-4xl">
              منصة واحدة لإدارة العيادة بالكامل
            </h1>
            <p className="mt-3 text-right text-sm font-normal leading-7 text-blue-100">
              الاستقبال، المواعيد، الملفات الطبية، الروشتات، الفحوصات، والإدارة المالية في واجهة
              عربية واحدة تعمل بسلاسة على سطح المكتب.
            </p>
            <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { icon: Users, label: 'لوحة تحكم الاستقبال' },
                { icon: Stethoscope, label: 'لوحة الطبيب والمواعيد' },
                { icon: ShieldCheck, label: 'إدارة العيادة والصلاحيات' },
              ].map(({ icon: Icon, label }) => (
                <div key={label} className="rounded-lg bg-white/10 p-3">
                  <Icon className="h-5 w-5 text-teal-200" aria-hidden="true" />
                  <p className="mt-2 text-right text-xs font-semibold leading-4 text-white">{label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            <span className="font-mono text-xs font-bold text-white">#CL-402</span>
            <span className="text-xs font-medium text-blue-100">
              بيانات المرضى محفوظة داخل العيادة ومحمية بصلاحيات الدخول
            </span>
          </div>
        </section>

        <section className="flex items-center justify-center px-4 py-8 sm:px-8 lg:px-10 lg:py-12">
          <div className="w-full max-w-[520px]">
            <div className="overflow-hidden rounded-xl bg-white p-6 shadow-[0px_1px_3px_0px_rgba(15,43,72,0.04),0px_4px_24px_-4px_rgba(15,43,72,0.08)] sm:p-8">
              <ClinicLogo />
              <LoginForm onSuccess={onLogin} />
              <OwnerActivationForm />

              <div className="pt-4">
                <div className="rounded-lg bg-blue-50/40 p-3">
                  <div className="flex items-center justify-center gap-1">
                    <p className="text-center text-xs font-normal leading-4 text-zinc-700">
                      يتعرف النظام تلقائيًا على صلاحيات الحساب ويوجهك للواجهة المناسبة.
                    </p>
                    <ShieldCheck className="h-3.5 w-2.5 shrink-0 text-emerald-700" aria-hidden="true" />
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-1 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setRegistrationNotice('تسجيل المنشآت الطبية متاح فقط عبر مالك المنصة وليس للتسجيل العام.')
                      }
                      className="text-center text-xs font-bold leading-4 text-emerald-700 hover:underline"
                    >
                      تسجيل منشأة طبية جديدة
                    </button>
                    <span className="text-center text-xs font-semibold leading-4 text-zinc-700">
                      ليس لديك حساب لمنشأتك؟
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-4">
                <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-1">
                  <span className="text-[10px] font-semibold leading-4 text-zinc-700">
                    المرضى والمواعيد والملفات الطبية تعمل ببيانات العيادة الحقيقية
                  </span>
                  <span className="text-[10px] font-semibold leading-4 text-neutral-300">|</span>
                  <span className="text-[10px] font-semibold leading-4 text-zinc-700">
                    الدخول محمي بجلسة خادم ومصادقة ثنائية
                  </span>
                  <ShieldCheck className="h-3 w-2 text-emerald-700" aria-hidden="true" />
                </div>
              </div>

              {registrationNotice ? (
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-3 rounded-md bg-emerald-50 p-2 text-center text-[11px] font-medium leading-4 text-emerald-800"
                >
                  {registrationNotice}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
