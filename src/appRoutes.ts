export const APP_ROUTES = [
  'login',
  'owner',
  'portal',
  'dashboard',
  'reception',
  'patients',
  'record',
  'prescriptions',
  'labs',
  'settings',
] as const

export type AppRoute = (typeof APP_ROUTES)[number]
export type Navigate = (route: AppRoute, query?: Record<string, string>) => void

export const routeTitles: Record<AppRoute, string> = {
  login: 'تسجيل الدخول',
  owner: 'لوحة مالك المنصة',
  portal: 'بوابة المريض الرقمية',
  dashboard: 'لوحة الطبيب والمواعيد',
  reception: 'لوحة تحكم الاستقبال',
  patients: 'إدارة المرضى والمواعيد',
  record: 'السجل الطبي للمريض',
  prescriptions: 'الروشتات والأدوية',
  labs: 'المختبر والفحوصات',
  settings: 'إدارة العيادة والمراكز',
}

function readHash(hash: string) {
  const withoutPrefix = hash.replace(/^#\/?/, '')
  const [path, queryString = ''] = withoutPrefix.split('?')
  return { path, params: new URLSearchParams(queryString) }
}

export function routeFromHash(hash: string = window.location.hash): AppRoute {
  const { path } = readHash(hash)
  return APP_ROUTES.find((route) => route === path) ?? 'login'
}

export function patientMrnFromHash(hash: string = window.location.hash): string | null {
  const { params } = readHash(hash)
  return params.get('patient')
}

export function queryFromHash(hash: string = window.location.hash): Record<string, string> {
  const { params } = readHash(hash)
  return Object.fromEntries(params.entries())
}

export function hashForRoute(route: AppRoute, query?: Record<string, string>): string {
  const suffix = query ? `?${new URLSearchParams(query).toString()}` : ''
  return `#/${route}${suffix}`
}
