import type { ApiFieldErrors, Me } from '../auth/types'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:3000/api/v1').replace(/\/+$/, '')

let csrfToken: string | null = null

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: ApiFieldErrors

  constructor(input: { status: number; code: string; message: string; fieldErrors?: ApiFieldErrors }) {
    super(input.message)
    this.name = 'ApiError'
    this.status = input.status
    this.code = input.code
    this.fieldErrors = input.fieldErrors ?? {}
  }
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
}

function isMutating(method: string): boolean {
  return method === 'POST' || method === 'PATCH' || method === 'DELETE'
}

async function readProblem(response: Response): Promise<ApiError> {
  let payload: Record<string, unknown> = {}
  try {
    payload = (await response.json()) as Record<string, unknown>
  } catch {
    payload = {}
  }
  const rawFieldErrors = payload.fieldErrors
  const fieldErrors: ApiFieldErrors = {}
  if (Array.isArray(rawFieldErrors)) {
    for (const entry of rawFieldErrors as Array<{ field?: unknown; message?: unknown }>) {
      if (typeof entry?.field !== 'string') continue
      const field = entry.field
      fieldErrors[field] = [...(fieldErrors[field] ?? []), String(entry.message ?? '')]
    }
  } else if (rawFieldErrors && typeof rawFieldErrors === 'object') {
    Object.assign(fieldErrors, rawFieldErrors as ApiFieldErrors)
  }
  return new ApiError({
    status: response.status,
    code: typeof payload.code === 'string' ? payload.code : `HTTP_${response.status}`,
    message: typeof payload.message === 'string' ? payload.message : 'تعذر إكمال الطلب. يُرجى المحاولة لاحقاً.',
    fieldErrors,
  })
}

async function ensureCsrf(): Promise<string> {
  if (csrfToken) return csrfToken

  let response: Response
  try {
    response = await fetch(`${API_BASE}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
    })
  } catch {
    // A CSP or network failure here must not escape as a raw TypeError,
    // otherwise the UI can only show a generic unexpected-error message.
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'تعذر الاتصال بالخادم. تحقق من تشغيل الخدمة.' })
  }

  if (!response.ok) throw await readProblem(response)

  let payload: { csrfToken?: string }
  try {
    payload = (await response.json()) as { csrfToken?: string }
  } catch {
    throw new ApiError({ status: 502, code: 'CSRF_RESPONSE_INVALID', message: 'استجابة الخادم غير صالحة.' })
  }
  if (!payload.csrfToken) throw new ApiError({ status: 502, code: 'CSRF_MISSING', message: 'تعذر تهيئة طلب آمن.' })
  csrfToken = payload.csrfToken
  return csrfToken
}

export function resetCsrfCache(): void {
  csrfToken = null
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  const headers = new Headers({ accept: 'application/json' })
  if (options.body !== undefined) headers.set('content-type', 'application/json')
  if (isMutating(method)) headers.set('x-csrf-token', await ensureCsrf())

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'تعذر الاتصال بالخادم. تحقق من تشغيل الخدمة.' })
  }

  // Login, MFA verification, and tenant selection rotate the session and its
  // CSRF token. Adopt the server-issued replacement before the next mutation.
  const rotatedCsrf = response.headers.get('x-csrf-token')
  if (rotatedCsrf) csrfToken = rotatedCsrf

  if (!response.ok) {
    const error = await readProblem(response)
    if (error.code === 'CSRF_INVALID' || error.code === 'CSRF_MISSING') resetCsrfCache()
    throw error
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export const authApi = {
  async login(identifier: string, password: string) {
    return apiRequest<{ status: 'ok' | 'mfa_required'; challengeId?: string; landing?: string }>('/auth/login', {
      method: 'POST',
      body: { identifier, password },
    })
  },

  async verifyMfa(challengeId: string, secret: string) {
    const isRecovery = secret.replace(/\s/g, '').length > 6
    return apiRequest<{ status: 'ok'; landing?: string }>('/auth/mfa/verify', {
      method: 'POST',
      body: isRecovery ? { challengeId, recoveryCode: secret.trim() } : { challengeId, code: secret.trim() },
    })
  },

  async enrollTotp() {
    return apiRequest<{ secret: string; uri: string; note?: string }>('/auth/mfa/totp/enroll', {
      method: 'POST',
      body: {},
    })
  },

  async activateTotp(code: string) {
    return apiRequest<{ status: 'ok'; recoveryCodes: string[] }>('/auth/mfa/totp/activate', {
      method: 'POST',
      body: { code },
    })
  },

  async getMe() {
    return apiRequest<Me>('/auth/me')
  },

  async selectTenant(tenantId?: string) {
    return apiRequest<{ status: 'ok'; tenantId: string }>('/auth/tenant', {
      method: 'POST',
      body: tenantId ? { tenantId } : {},
    })
  },

  async logout() {
    return apiRequest<{ status: 'ok' }>('/auth/logout', { method: 'POST', body: {} })
  },
}
