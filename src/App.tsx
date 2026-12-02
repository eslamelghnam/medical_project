import { lazy, Suspense, useEffect, useState } from 'react'
import {
  hashForRoute,
  patientMrnFromHash,
  queryFromHash,
  routeFromHash,
  routeTitles,
  type AppRoute,
  type Navigate,
} from './appRoutes'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/useAuth'
import { canAccess, landingRoute } from './auth/access'
import type { Me } from './auth/types'
import { LoginPage } from './pages/LoginPage'
import { MfaEnrollmentScreen } from './components/MfaEnrollmentScreen'

// Route-level chunks: the login shell stays small and clinical/owner surfaces
// are fetched only after the server confirms the session and permission.
const ClinicSettingsPage = lazy(() =>
  import('./pages/ClinicSettingsPage').then((module) => ({ default: module.ClinicSettingsPage })),
)
const DoctorWorkspacePage = lazy(() =>
  import('./pages/DoctorWorkspacePage').then((module) => ({ default: module.DoctorWorkspacePage })),
)
const LabsPage = lazy(() => import('./pages/LabsPage').then((module) => ({ default: module.LabsPage })))
const PatientFilePage = lazy(() =>
  import('./pages/PatientFilePage').then((module) => ({ default: module.PatientFilePage })),
)
const PatientPortalPage = lazy(() =>
  import('./pages/PatientPortalPage').then((module) => ({ default: module.PatientPortalPage })),
)
const PatientsPage = lazy(() =>
  import('./pages/PatientsPage').then((module) => ({ default: module.PatientsPage })),
)
const PlatformOwnerDashboardPage = lazy(() =>
  import('./pages/PlatformOwnerDashboardPage').then((module) => ({
    default: module.PlatformOwnerDashboardPage,
  })),
)
const PrescriptionsPage = lazy(() =>
  import('./pages/PrescriptionsPage').then((module) => ({ default: module.PrescriptionsPage })),
)
const ReceptionWorkspacePage = lazy(() =>
  import('./pages/ReceptionWorkspacePage').then((module) => ({ default: module.ReceptionWorkspacePage })),
)

function LoadingScreen() {
  return (
    <main dir="rtl" lang="ar" className="flex min-h-screen items-center justify-center bg-slate-50 font-sans text-slate-900">
      <div className="rounded-lg bg-white px-6 py-5 text-center shadow-sm">
        <p className="text-sm font-semibold">جارٍ التحقق من الجلسة...</p>
        <p className="mt-1 text-xs text-zinc-500">لا يتم الوصول إلى أي واجهة قبل تأكيد الهوية من الخادم.</p>
      </div>
    </main>
  )
}

function ForbiddenScreen({ me, navigate }: { me: Me; navigate: Navigate }) {
  const { logout } = useAuth()
  const landing = landingRoute(me)
  return (
    <main dir="rtl" lang="ar" className="flex min-h-screen items-center justify-center bg-slate-50 p-4 font-sans text-slate-900">
      <div className="w-full max-w-md rounded-lg bg-white p-6 text-center shadow-sm">
        <h1 className="text-lg font-bold">لا تملك صلاحية الوصول إلى هذه الواجهة</h1>
        <p className="mt-2 text-xs leading-6 text-zinc-600">
          تم تحديد الصلاحيات من الخادم بناءً على الجلسة وعضوية العيادة النشطة.
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => navigate(landing)}
            className="rounded-sm bg-sky-950 px-4 py-2 text-xs font-semibold text-white"
          >
            العودة إلى الواجهة المصرّح بها
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-sm border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    </main>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Suspense fallback={<LoadingScreen />}>
        <AppRoutes />
      </Suspense>
    </AuthProvider>
  )
}

function AppRoutes() {
  const { status, me } = useAuth()
  const [hash, setHash] = useState(window.location.hash)
  const route: AppRoute = routeFromHash(hash)
  const query = queryFromHash(hash)
  const patientMrn = patientMrnFromHash(hash)

  useEffect(() => {
    const handleHashChange = () => {
      setHash(window.location.hash)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  useEffect(() => {
    document.title = `عيادتي برو | ${routeTitles[route]}`
  }, [route])

  const navigate: Navigate = (nextRoute, nextQuery) => {
    window.location.hash = hashForRoute(nextRoute, nextQuery)
    setHash(window.location.hash)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  useEffect(() => {
    if (status === 'loading') return
    if (status === 'authenticated' && me && route === 'login') {
      window.location.hash = hashForRoute(landingRoute(me))
      return
    }
    if (status !== 'authenticated' && route !== 'login') {
      window.location.hash = hashForRoute('login')
    }
  }, [status, me, route])

  if (status === 'loading') return <LoadingScreen />

  if (status !== 'authenticated' || !me) {
    return <LoginPage onLogin={(authenticated) => navigate(landingRoute(authenticated))} />
  }

  // Privileged accounts (tenant owners and platform admins) must enroll TOTP
  // before any route is accessible. Without this screen a restored session
  // would remain on the login route showing the session spinner forever.
  if (me.mfa.enrollmentRequired) return <MfaEnrollmentScreen />

  if (route === 'login') return <LoadingScreen />

  if (!canAccess(route, me)) return <ForbiddenScreen me={me} navigate={navigate} />

  if (route === 'owner') {
    return <PlatformOwnerDashboardPage navigate={navigate} section={query.section} />
  }

  if (route === 'portal') {
    return <PatientPortalPage navigate={navigate} section={query.section} />
  }

  if (route === 'reception') {
    return <ReceptionWorkspacePage navigate={navigate} />
  }

  if (route === 'patients') {
    return <PatientsPage navigate={navigate} />
  }

  if (route === 'dashboard') {
    return <DoctorWorkspacePage navigate={navigate} />
  }

  if (route === 'record') {
    return (
      <PatientFilePage
        navigate={navigate}
        patientMrn={patientMrn ?? undefined}
        patientName={query.patientName}
        appointmentId={query.appointment}
        appointmentCode={query.appointmentCode}
        examinationContext={query.context}
        encounterId={query.encounter ?? null}
      />
    )
  }

  if (route === 'prescriptions') {
    return <PrescriptionsPage navigate={navigate} />
  }

  if (route === 'labs') {
    return <LabsPage navigate={navigate} />
  }

  if (route === 'settings') {
    return <ClinicSettingsPage navigate={navigate} />
  }

  return <LoginPage onLogin={(authenticated) => navigate(landingRoute(authenticated))} />
}
