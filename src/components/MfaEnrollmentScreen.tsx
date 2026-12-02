import { useState, type FormEvent } from 'react'
import { Check, Copy, KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import { ApiError, authApi } from '../lib/authApi'

type Stage = 'intro' | 'code' | 'recovery'

function messageFrom(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'تعذر إكمال تفعيل المصادقة الثنائية. حاول مرة أخرى.'
}

export function MfaEnrollmentScreen() {
  const { logout, refresh } = useAuth()
  const [stage, setStage] = useState<Stage>('intro')
  const [secret, setSecret] = useState('')
  const [code, setCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const startEnrollment = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await authApi.enrollTotp()
      setSecret(result.secret)
      setStage('code')
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  const activate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!code.trim()) {
      setError('يرجى إدخال رمز التحقق المكوّن من 6 أرقام.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await authApi.activateTotp(code.trim())
      setRecoveryCodes(result.recoveryCodes)
      setStage('recovery')
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  const copySecret = async () => {
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('تعذر نسخ المفتاح تلقائياً. انسخه يدوياً.')
    }
  }

  return (
    <main dir="rtl" lang="ar" className="flex min-h-screen items-center justify-center bg-slate-50 p-4 font-sans text-slate-900">
      <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-sky-950" aria-hidden="true" />
          <h1 className="text-lg font-bold">تفعيل المصادقة الثنائية</h1>
        </div>
        <p className="mt-2 text-xs leading-6 text-zinc-600">
          حساب مالك العيادة يتطلب المصادقة الثنائية قبل فتح لوحة الإدارة. هذا الإجراء يحمي بيانات
          العيادة حتى لو تسربت كلمة المرور.
        </p>

        {stage === 'intro' ? (
          <button
            type="button"
            onClick={() => void startEnrollment()}
            disabled={busy}
            className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-sky-950 text-sm font-semibold text-white transition-colors hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
            <span>{busy ? 'جارٍ تجهيز المفتاح...' : 'بدء التفعيل'}</span>
          </button>
        ) : null}

        {stage === 'code' ? (
          <form noValidate onSubmit={activate} className="mt-5 flex flex-col gap-4">
            <div className="rounded-md bg-sky-50 p-3 text-xs leading-6 text-sky-950">
              أضف المفتاح التالي إلى تطبيق المصادقة (Google Authenticator أو ما يعادله)، ثم أدخل
              الرمز المكوّن من 6 أرقام.
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold text-slate-700">مفتاح المصادقة</p>
              <div className="flex items-stretch gap-2">
                <code
                  dir="ltr"
                  className="min-w-0 flex-1 overflow-x-auto rounded-sm border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs tracking-wider text-slate-900"
                >
                  {secret}
                </code>
                <button
                  type="button"
                  onClick={() => void copySecret()}
                  className="flex shrink-0 items-center gap-1 rounded-sm border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="mfa-enrollment-code" className="mb-1 block text-xs font-semibold text-slate-700">
                رمز التحقق
              </label>
              <input
                id="mfa-enrollment-code"
                name="mfa-enrollment-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                  if (error) setError('')
                }}
                placeholder="••••••"
                className="h-11 w-full rounded-sm border border-slate-200 bg-white px-3 text-center font-mono text-sm tracking-widest text-slate-900 outline-none transition-colors placeholder:text-neutral-300 focus:border-sky-950"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-sky-950 text-sm font-semibold text-white transition-colors hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
              <span>{busy ? 'جارٍ التفعيل...' : 'تأكيد وتفعيل'}</span>
            </button>
          </form>
        ) : null}

        {stage === 'recovery' ? (
          <div className="mt-5 flex flex-col gap-4">
            <div className="rounded-md bg-amber-50 p-3 text-xs leading-6 text-amber-950">
              احفظ رموز الاستعادة الآن. لن تظهر مرة أخرى، ويستخدم أحدها للدخول إذا فقدت تطبيق
              المصادقة.
            </div>
            <div dir="ltr" className="grid grid-cols-2 gap-2 rounded-sm border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900">
              {recoveryCodes.map((recoveryCode) => (
                <span key={recoveryCode}>{recoveryCode}</span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={busy}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-sky-950 text-sm font-semibold text-white transition-colors hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
              <span>متابعة إلى العيادة</span>
            </button>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="mt-3 rounded-md bg-rose-50 p-2 text-center text-[11px] font-medium leading-4 text-rose-700">
            {error}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => void logout()}
          disabled={busy}
          className="mx-auto mt-4 flex items-center gap-1 text-xs font-semibold text-slate-600 hover:underline disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>تسجيل الخروج</span>
        </button>
      </div>
    </main>
  )
}
