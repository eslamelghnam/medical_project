import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react'
import type { Navigate } from '../appRoutes'
import { ApiError } from '../lib/authApi'
import { portalApi, type PortalAccount } from '../lib/portalApi'
import { portalOtpRequestSchema, portalOtpVerifySchema, portalMessageSchema } from '../schemas/portal'
import type { PortalData } from '../data/patientPortal'
import { loadPortalData } from '../data/patientPortal'
import {
  PortalFooter,
} from '../components/portal/PortalFooter'
import {
  PortalHeader,
  type PortalSection,
} from '../components/portal/PortalHeader'
import {
  AppointmentsPanel,
  AskDoctorPanel,
  BillingPanel,
  LabsPanel,
  OverviewPanel,
  PrescriptionsPanel,
} from '../components/portal/PortalPanels'
import {
  PortalTabs,
  type PortalTab,
} from '../components/portal/PortalTabs'

const CLINIC_NAME = 'بوابة العيادة'
const SUPPORT_PHONE = 'غير مسجل'

type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated'
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

function messageFrom(error: unknown, fallback: string): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return fallback
}

const PORTAL_SECTIONS: PortalSection[] = [
  'overview', 'appointments', 'prescriptions', 'labs', 'billing', 'messages',
]

function asPortalSection(value: string | undefined): PortalSection {
  return PORTAL_SECTIONS.find((item) => item === value) ?? 'overview'
}

function PanelFrame({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6">{children}</div>
}

export function PatientPortalPage({
  section: initialSection,
}: { navigate?: Navigate; section?: string } = {}) {
  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking')
  const [accounts, setAccounts] = useState<PortalAccount[]>([])
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [data, setData] = useState<PortalData | null>(null)
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('idle')
  const [loadError, setLoadError] = useState('')
  const [authError, setAuthError] = useState('')
  const [revision, setRevision] = useState(0)
  const [section, setSection] = useState<PortalSection>(asPortalSection(initialSection))
  const [announcement, setAnnouncement] = useState('')
  const [accountOpen, setAccountOpen] = useState(false)
  const [identifier, setIdentifier] = useState('')
  const [code, setCode] = useState('')
  const [otpMessage, setOtpMessage] = useState('')
  const [otpError, setOtpError] = useState('')
  const [otpBusy, setOtpBusy] = useState(false)
  const accountDialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!accountOpen) return
    const dialog = accountDialogRef.current
    const previous = document.activeElement as HTMLElement | null
    dialog?.querySelector<HTMLElement>('button')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      previous?.focus()
    }
  }, [accountOpen])

  useEffect(() => {
    let active = true
    portalApi
      .getMe()
      .then((me) => {
        if (!active) return
        setAccounts(me.patients)
        setSelectedPatientId((current) =>
          me.patients.some((item) => item.patientId === current) ? current : me.patients[0]?.patientId ?? '',
        )
        setData(null)
        setLoadError('')
        setAuthError('')
        setLoadStatus(me.patients.length > 0 ? 'loading' : 'idle')
        setAuthStatus('authenticated')
      })
      .catch((error: unknown) => {
        if (!active) return
        setAccounts([])
        setSelectedPatientId('')
        setData(null)
        setLoadStatus('idle')
        setAuthStatus('unauthenticated')
        setAuthError(
          error instanceof ApiError && error.status === 401
            ? ''
            : messageFrom(error, 'تعذر التحقق من جلسة البوابة.'),
        )
      })
    return () => { active = false }
  }, [revision])

  useEffect(() => {
    let active = true
    if (authStatus !== 'authenticated' || !selectedPatientId) {
      return () => { active = false }
    }
    loadPortalData(selectedPatientId)
      .then((result) => {
        if (!active) return
        setData(result)
        setLoadStatus('ready')
      })
      .catch((error: unknown) => {
        if (!active) return
        setData(null)
        setLoadError(messageFrom(error, 'تعذر تحميل بيانات البوابة.'))
        setLoadStatus('error')
      })
    return () => { active = false }
  }, [authStatus, selectedPatientId, revision])

  const notify = (message: string) => setAnnouncement(message)

  const requestOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = portalOtpRequestSchema.safeParse({ identifier })
    if (!parsed.success) {
      setOtpError(parsed.error.issues[0]?.message ?? 'تحقق من المعرّف.')
      return
    }
    setOtpBusy(true)
    setOtpError('')
    try {
      const result = await portalApi.requestOtp(parsed.data.identifier)
      setOtpMessage(result.message)
    } catch (error) {
      setOtpMessage('')
      setOtpError(messageFrom(error, 'تعذر إرسال رمز الدخول.'))
    } finally {
      setOtpBusy(false)
    }
  }

  const verifyOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = portalOtpVerifySchema.safeParse({ identifier, code })
    if (!parsed.success) {
      setOtpError(parsed.error.issues[0]?.message ?? 'تحقق من رمز الدخول.')
      return
    }
    setOtpBusy(true)
    setOtpError('')
    try {
      await portalApi.verifyOtp(parsed.data.identifier, parsed.data.code)
      setCode('')
      setOtpMessage('تم تأكيد الدخول.')
      setRevision((value) => value + 1)
    } catch (error) {
      setOtpError(messageFrom(error, 'تعذر تأكيد رمز الدخول.'))
    } finally {
      setOtpBusy(false)
    }
  }

  const logout = async () => {
    let serverLogoutFailed = false
    try {
      await portalApi.logout()
    } catch {
      serverLogoutFailed = true
    } finally {
      setAccountOpen(false)
      setData(null)
      setAccounts([])
      setSelectedPatientId('')
      setAuthStatus('unauthenticated')
      setRevision((value) => value + 1)
      setAnnouncement(
        serverLogoutFailed
          ? 'تم مسح جلسة البوابة من هذا الجهاز، لكن الخادم لم يؤكد إنهاءها. أعد المحاولة عند توفر الاتصال.'
          : 'تم إنهاء جلسة البوابة على الخادم.',
      )
    }
  }

  const sendMessage = async (input: { subject: string; body: string }) => {
    const parsed = portalMessageSchema.safeParse(input)
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? 'تحقق من الرسالة.')
    }
    if (!selectedPatientId) throw new Error('لا توجد جلسة بوابة نشطة.')
    await portalApi.sendMessage(selectedPatientId, {
      ...(parsed.data.subject ? { subject: parsed.data.subject } : {}),
      body: parsed.data.body,
    })
    setRevision((value) => value + 1)
  }

  if (authStatus === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div role="status" className="flex items-center gap-2 text-sm text-slate-700">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          جارٍ التحقق من جلسة البوابة...
        </div>
      </div>
    )
  }

  if (authStatus === 'unauthenticated' || !data) {
    return (
      <div dir="rtl" className="flex min-h-screen flex-col bg-slate-50">
        <div className="flex flex-1 items-center justify-center px-4 py-10">
          <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="text-right">
                <h1 className="text-lg font-bold text-slate-900">دخول بوابة المريض</h1>
                <p className="mt-0.5 text-[11px] text-slate-500">يُستخدم المعرّف المرتبط بحسابك في العيادة.</p>
              </div>
            </div>

            {authStatus === 'unauthenticated' ? (
              <>
                {authError ? (
                  <div role="alert" className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-red-800">
                    <p>{authError}</p>
                    <button type="button" onClick={() => setRevision((value) => value + 1)} className="mt-1 underline">
                      إعادة المحاولة
                    </button>
                  </div>
                ) : null}
                <form onSubmit={requestOtp} className="space-y-3" noValidate>
                  <label htmlFor="portal-identifier" className="block text-right text-xs font-semibold text-slate-900">
                    رقم الجوال أو البريد المسجل
                  </label>
                  <input
                    id="portal-identifier"
                    dir="ltr"
                    value={identifier}
                    onChange={(event) => { setIdentifier(event.target.value); setOtpError('') }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm"
                    placeholder="+9665xxxxxxxx"
                  />
                  <button
                    type="submit"
                    disabled={otpBusy}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    طلب رمز الدخول
                  </button>
                </form>

                <form onSubmit={verifyOtp} className="mt-4 space-y-3 border-t border-slate-100 pt-4" noValidate>
                  <label htmlFor="portal-code" className="block text-right text-xs font-semibold text-slate-900">
                    رمز الدخول (6 أرقام)
                  </label>
                  <input
                    id="portal-code"
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(event) => { setCode(event.target.value.replace(/\D/g, '')); setOtpError('') }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm tracking-widest"
                    placeholder="000000"
                  />
                  <button
                    type="submit"
                    disabled={otpBusy || code.length !== 6}
                    className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    تأكيد الدخول
                  </button>
                </form>

                {otpMessage ? (
                  <p role="status" className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-xs leading-5 text-emerald-800">
                    <CheckCircle2 className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" />
                    {otpMessage}
                  </p>
                ) : null}
                {otpError ? (
                  <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-red-800">
                    <AlertCircle className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" />
                    {otpError}
                  </p>
                ) : null}
                <p className="mt-4 text-[11px] leading-5 text-slate-500">
                  إرسال الرموز يعتمد على مزوّد OTP مُهيّأ في الخادم. إذا كان غير مفعّل، سيظهر تنبيه واضح ولن تُفتح أي بيانات.
                </p>
              </>
            ) : (
              <div className="space-y-3">
                {accounts.length === 0 ? (
                  <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700">
                    لا يوجد مريض مرتبط بحساب البوابة هذا.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {accounts.map((account) => (
                      <li key={account.patientId}>
                        <button
                          type="button"
                          onClick={() => { setSelectedPatientId(account.patientId); setLoadError(''); setLoadStatus('loading') }}
                          className="w-full rounded-lg border border-slate-200 p-3 text-right text-xs hover:bg-slate-50"
                        >
                          <span className="font-semibold text-slate-900">{account.patientId}</span>
                          <span className="mt-1 block text-[10px] text-slate-500">{account.relationshipCode}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {loadStatus === 'error' ? (
                  <div className="rounded-lg bg-rose-50 p-3 text-xs text-red-800">
                    <p>{loadError}</p>
                    <button type="button" onClick={() => setRevision((value) => value + 1)} className="mt-2 underline">
                      إعادة المحاولة
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </div>
        <PortalFooter clinicName={CLINIC_NAME} supportPhone={SUPPORT_PHONE} onAction={notify} />
        <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
      </div>
    )
  }

  const panelProps = { data, onAction: notify, onSendMessage: sendMessage }
  const isTabSection: (value: PortalSection) => value is PortalTab = (value) =>
    value === 'overview' || value === 'prescriptions' || value === 'labs' || value === 'messages'

  return (
    <div dir="rtl" className="flex min-h-screen flex-col bg-slate-50">
      <PortalHeader
        data={data}
        active={section}
        navigate={setSection}
        onAccount={() => setAccountOpen(true)}
        onAction={notify}
        clinicName={CLINIC_NAME}
      />

      {isTabSection(section) ? (
        <PortalTabs
          active={section}
          onChange={setSection}
          prescriptionCount={data.prescriptions.length}
          labCount={data.labs.length}
        />
      ) : null}

      <main className="flex-1">
        {loadStatus === 'loading' ? (
          <PanelFrame>
            <div role="status" className="flex items-center gap-2 rounded-lg bg-white p-5 text-xs text-slate-700 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              جارٍ تحميل بيانات البوابة من الخادم...
            </div>
          </PanelFrame>
        ) : null}
        {loadStatus === 'error' ? (
          <PanelFrame>
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-red-800">
              <p>{loadError}</p>
              <button type="button" onClick={() => setRevision((value) => value + 1)} className="mt-2 underline">إعادة المحاولة</button>
            </div>
          </PanelFrame>
        ) : null}
        {loadStatus === 'ready' ? (
          <PanelFrame>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-600">
              <p>
                جلسة البوابة • {data.session.patientId} • آخر تحديث: {data.lastUpdated}
              </p>
              <p className="text-emerald-700">{data.verification.status}</p>
            </div>
            {section === 'overview' ? <OverviewPanel {...panelProps} /> : null}
            {section === 'appointments' ? <AppointmentsPanel {...panelProps} /> : null}
            {section === 'prescriptions' ? <PrescriptionsPanel {...panelProps} /> : null}
            {section === 'labs' ? <LabsPanel {...panelProps} /> : null}
            {section === 'billing' ? <BillingPanel {...panelProps} /> : null}
            {section === 'messages' ? <AskDoctorPanel {...panelProps} /> : null}
          </PanelFrame>
        ) : null}
      </main>

      {accountOpen ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div ref={accountDialogRef} role="dialog" aria-modal="true" aria-label="حساب البوابة" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">الحسابات المرتبطة بالجلسة</h2>
              <button type="button" onClick={() => setAccountOpen(false)} aria-label="إغلاق" className="rounded-md p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="space-y-2">
              {accounts.map((account) => (
                <li key={account.patientId}>
                  <button
                    type="button"
                    onClick={() => { setSelectedPatientId(account.patientId); setLoadError(''); setLoadStatus('loading'); setAccountOpen(false) }}
                    className={`w-full rounded-lg border p-3 text-right text-xs ${
                      account.patientId === selectedPatientId ? 'border-emerald-700 bg-emerald-50' : 'border-slate-200'
                    }`}
                  >
                    <span className="font-semibold text-slate-900">{account.patientId}</span>
                    <span className="mt-1 block text-[10px] text-slate-500">{account.relationshipCode}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-5 text-slate-500">
              تظهر فقط السجلات التي يسمح الخادم بالوصول إليها لهذه الجلسة. لا يمكن فتح مريض آخر عبر الرابط أو التخزين المحلي.
            </p>
            <button
              type="button"
              onClick={() => { void logout() }}
              className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              تسجيل الخروج
            </button>
          </div>
        </div>
      ) : null}

      <PortalFooter clinicName={CLINIC_NAME} supportPhone={SUPPORT_PHONE} onAction={notify} />
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
    </div>
  )
}
