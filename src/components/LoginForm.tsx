import { useState, type FormEvent } from 'react'
import { Eye, EyeOff, KeyRound, Loader2, LogIn, ShieldCheck, UserRound } from 'lucide-react'
import { FormField } from './FormField'
import { useAuth } from '../auth/useAuth'
import type { Me } from '../auth/types'
import { ApiError } from '../lib/authApi'

type FieldErrors = {
  identifier?: string
  password?: string
  secret?: string
}

type LoginFormProps = {
  onSuccess?: (me: Me) => void
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^05\d{8}$/

function apiIdentifier(value: string): string {
  const normalized = value.trim().replace(/[\s-]/g, '')
  return PHONE_PATTERN.test(normalized) ? `+966${normalized.slice(1)}` : normalized
}

export function LoginForm({ onSuccess }: LoginFormProps) {
  const { status, challengeId: contextChallengeId, login, verifyMfa, logout, error, clearError, notice } = useAuth()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [recoveryNotice, setRecoveryNotice] = useState('')
  const [step, setStep] = useState<'credentials' | 'mfa'>('credentials')
  const [challengeId, setChallengeId] = useState<string | null>(null)
  const [secret, setSecret] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  const activeStep = status === 'mfa_required' && contextChallengeId ? 'mfa' : step
  const activeChallengeId = challengeId ?? contextChallengeId

  const validateCredentials = (): FieldErrors => {
    const nextErrors: FieldErrors = {}
    const normalized = identifier.trim().replace(/[\s-]/g, '')
    if (!normalized) {
      nextErrors.identifier = 'يرجى إدخال رقم الهاتف أو البريد الإلكتروني.'
    } else if (!EMAIL_PATTERN.test(normalized) && !PHONE_PATTERN.test(normalized)) {
      nextErrors.identifier = 'يرجى إدخال رقم هاتف أو بريد إلكتروني صحيح.'
    }
    if (!password) nextErrors.password = 'يرجى إدخال كلمة المرور.'
    return nextErrors
  }

  const handleCredentials = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validateCredentials()
    setErrors(nextErrors)
    clearError()
    if (Object.keys(nextErrors).length > 0) return

    setIsSubmitting(true)
    try {
      const result = await login(apiIdentifier(identifier), password)
      if (result.status === 'mfa_required') {
        setChallengeId(result.challengeId)
        setStep('mfa')
        return
      }
      onSuccess?.(result.me)
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : null
      if (apiError?.fieldErrors.identifier?.[0] || apiError?.fieldErrors.password?.[0]) {
        setErrors((previous) => ({
          ...previous,
          identifier: apiError.fieldErrors.identifier?.[0],
          password: apiError.fieldErrors.password?.[0],
        }))
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleMfa = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    clearError()
    if (!secret.trim()) {
      setErrors({ secret: 'يرجى إدخال رمز المصادقة الثنائية أو رمز الاستعادة.' })
      return
    }
    setIsSubmitting(true)
    try {
      const result = await verifyMfa(secret, activeChallengeId ?? undefined)
      onSuccess?.(result.me)
    } catch {
      // The shared error message is rendered below the form.
    } finally {
      setIsSubmitting(false)
    }
  }

  if (activeStep === 'mfa') {
    return (
      <form noValidate onSubmit={handleMfa} className="flex w-full flex-col gap-3">
        <div className="rounded-md bg-sky-50 p-3 text-right text-xs font-medium leading-5 text-sky-950">
          أدخل رمز التحقق المكوّن من 6 أرقام من تطبيق المصادقة، أو أحد رموز الاستعادة.
        </div>
        <FormField
          id="mfa-secret"
          label="رمز التحقق أو رمز الاستعادة"
          icon={<KeyRound className="h-3 w-2.5 text-zinc-700" aria-hidden="true" />}
          error={errors.secret}
        >
          <input
            id="mfa-secret"
            name="mfa-secret"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={secret}
            onChange={(event) => {
              setSecret(event.target.value)
              if (errors.secret) setErrors((previous) => ({ ...previous, secret: undefined }))
            }}
            aria-invalid={Boolean(errors.secret)}
            aria-describedby={errors.secret ? 'mfa-secret-error' : undefined}
            placeholder="••••••"
            className="h-11 w-full rounded-sm border border-slate-200 bg-white px-3 text-center font-mono text-sm tracking-widest text-slate-900 outline-none transition-colors placeholder:text-neutral-300 focus:border-sky-950"
          />
        </FormField>

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-0.5 flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-sky-950 text-base font-semibold leading-6 text-white transition-colors hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          <span>{isSubmitting ? 'جارٍ التحقق...' : 'تأكيد التحقق'}</span>
        </button>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => {
            setStep('credentials')
            setSecret('')
            setChallengeId(null)
            setErrors({})
            clearError()
            void logout()
          }}
          className="text-xs font-semibold text-sky-950 hover:underline disabled:opacity-50"
        >
          العودة إلى تسجيل الدخول
        </button>

        {error ? (
          <p role="alert" className="rounded-md bg-rose-50 p-2 text-center text-[11px] font-medium leading-4 text-rose-700">
            {error.message}
          </p>
        ) : null}
        {notice ? (
          <p role="status" aria-live="polite" className="rounded-md bg-emerald-50 p-2 text-center text-[11px] font-medium leading-4 text-emerald-800">
            {notice}
          </p>
        ) : null}
      </form>
    )
  }

  return (
    <form noValidate onSubmit={handleCredentials} className="flex w-full flex-col gap-3">
      <FormField
        id="identifier"
        label="رقم الهاتف أو البريد الإلكتروني"
        icon={<UserRound className="h-2.5 w-2.5 text-zinc-700" aria-hidden="true" />}
        error={errors.identifier ?? error?.fieldErrors.identifier?.[0]}
      >
        <input
          id="identifier"
          name="identifier"
          type="text"
          inputMode="email"
          autoComplete="username"
          value={identifier}
          onChange={(event) => {
            setIdentifier(event.target.value)
            if (errors.identifier) setErrors((previous) => ({ ...previous, identifier: undefined }))
          }}
          aria-invalid={Boolean(errors.identifier || error?.fieldErrors.identifier)}
          aria-describedby={errors.identifier || error?.fieldErrors.identifier ? 'identifier-error' : undefined}
          placeholder="مثال: 05XXXXXXXX أو doctor@clinic.com"
          className="h-11 w-full rounded-sm border border-slate-200 bg-white px-3 text-right text-xs font-normal leading-5 text-slate-900 outline-none transition-colors placeholder:text-neutral-300 focus:border-sky-950"
        />
      </FormField>

      <FormField
        id="password"
        label="كلمة المرور"
        icon={<KeyRound className="h-3 w-2.5 text-zinc-700" aria-hidden="true" />}
        error={errors.password ?? error?.fieldErrors.password?.[0]}
        action={
          <button
            type="button"
            onClick={() => {
              clearError()
              setRecoveryNotice('لا تتوفر استعادة ذاتية لكلمة المرور؛ تواصل مع مالك العيادة أو مالك المنصة لإعادة تعيينها.')
            }}
            className="text-[10px] font-medium leading-4 text-emerald-700 hover:underline"
          >
            نسيت كلمة المرور؟
          </button>
        }
      >
        <div className="relative flex w-full items-center">
          <input
            id="password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              if (errors.password) setErrors((previous) => ({ ...previous, password: undefined }))
            }}
            aria-invalid={Boolean(errors.password || error?.fieldErrors.password)}
            aria-describedby={errors.password || error?.fieldErrors.password ? 'password-error' : undefined}
            placeholder="••••••••"
            className="h-11 w-full rounded-sm border border-slate-200 bg-white pl-10 pr-3 text-right font-mono text-xs font-normal leading-5 text-slate-900 outline-none transition-colors placeholder:text-neutral-300 focus:border-sky-950"
          />
          <button
            type="button"
            onClick={() => setShowPassword((visible) => !visible)}
            aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            className="absolute left-[10px] top-1/2 flex -translate-y-1/2 p-1 text-zinc-700 hover:text-slate-900"
          >
            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </FormField>

      <div className="flex w-full items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-0.5">
          <span className="text-[10px] font-semibold leading-4 text-emerald-700">جلسة محفوظة على الخادم</span>
          <ShieldCheck className="h-3 w-2.5 text-emerald-700" aria-hidden="true" />
        </div>
        <span className="text-[10px] font-medium leading-4 text-zinc-500">المصادقة الثنائية مطلوبة لإدارة المنصة</span>
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="mt-0.5 flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-sky-950 text-base font-semibold leading-6 text-white shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)] transition-colors hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogIn className="h-3 w-3" aria-hidden="true" />}
        <span>{isSubmitting ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول'}</span>
      </button>

      {recoveryNotice ? (
        <p role="status" aria-live="polite" className="rounded-md bg-blue-50 p-2 text-center text-[11px] font-medium leading-4 text-blue-800">
          {recoveryNotice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-md bg-rose-50 p-2 text-center text-[11px] font-medium leading-4 text-rose-700">
          {error.message}
        </p>
      ) : null}
      {notice ? (
        <p role="status" aria-live="polite" className="rounded-md bg-amber-50 p-2 text-center text-[11px] font-medium leading-4 text-amber-800">
          {notice}
        </p>
      ) : null}
    </form>
  )
}
