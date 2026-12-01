import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { landingRoute } from './access'
import type { ApiFieldErrors, Me } from './types'
import { ApiError, authApi } from '../lib/authApi'
import { AuthContext, type AuthStatus } from './authContextStore'

function asApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error

  // A duplicated module instance (for example after Vite HMR) can produce an
  // ApiError-shaped object that fails `instanceof`. Preserve the server's
  // message instead of replacing every such error with a generic one.
  if (error && typeof error === 'object') {
    const candidate = error as {
      status?: unknown
      code?: unknown
      message?: unknown
      fieldErrors?: unknown
    }
    if (
      typeof candidate.status === 'number' &&
      typeof candidate.code === 'string' &&
      typeof candidate.message === 'string'
    ) {
      return new ApiError({
        status: candidate.status,
        code: candidate.code,
        message: candidate.message,
        fieldErrors:
          candidate.fieldErrors && typeof candidate.fieldErrors === 'object'
            ? (candidate.fieldErrors as ApiFieldErrors)
            : {},
      })
    }
  }

  return new ApiError({ status: 0, code: 'UNKNOWN', message: 'حدث خطأ غير متوقع.' })
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [me, setMe] = useState<Me | null>(null)
  const [challengeId, setChallengeId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const restored = useRef(false)

  const loadMe = useCallback(async (): Promise<Me> => {
    const next = await authApi.getMe()
    if (next.scope === 'tenant_staff' && !next.activeTenantId) {
      try {
        await authApi.selectTenant()
      } catch {
        // A user with no selectable tenant stays authenticated but cannot enter tenant pages.
      }
      return authApi.getMe()
    }
    return next
  }, [])

  const restore = useCallback(async () => {
    try {
      const next = await loadMe()
      setMe(next)
      setStatus('authenticated')
    } catch (caught) {
      const apiError = asApiError(caught)
      setMe(null)
      setStatus('anonymous')
      if (['SESSION_EXPIRED', 'SESSION_INVALID'].includes(apiError.code)) setNotice(apiError.message)
    }
  }, [loadMe])

  useEffect(() => {
    if (restored.current) return
    restored.current = true
    void restore()
  }, [restore])

  const login = useCallback(
    async (identifier: string, password: string) => {
      setError(null)
      setNotice(null)
      try {
        const result = await authApi.login(identifier, password)
        if (result.status === 'mfa_required') {
          if (!result.challengeId) throw new ApiError({ status: 502, code: 'MFA_CHALLENGE_MISSING', message: 'تعذر بدء التحقق الثنائي.' })
          setChallengeId(result.challengeId)
          setStatus('mfa_required')
          return { status: 'mfa_required', challengeId: result.challengeId } as const
        }
        const next = await loadMe()
        setMe(next)
        setChallengeId(null)
        setStatus('authenticated')
        return { status: 'ok', me: next, landing: landingRoute(next) } as const
      } catch (caught) {
        const apiError = asApiError(caught)
        setError(apiError)
        throw apiError
      }
    },
    [loadMe],
  )

  const verifyMfa = useCallback(
    async (secret: string, challenge?: string) => {
      setError(null)
      const activeChallenge = challenge ?? challengeId
      if (!activeChallenge) {
        const apiError = new ApiError({ status: 400, code: 'MFA_CHALLENGE_MISSING', message: 'انتهت صلاحية طلب التحقق الثنائي.' })
        setError(apiError)
        throw apiError
      }
      try {
        await authApi.verifyMfa(activeChallenge, secret)
        const next = await loadMe()
        setMe(next)
        setChallengeId(null)
        setStatus('authenticated')
        return { status: 'ok', me: next, landing: landingRoute(next) } as const
      } catch (caught) {
        const apiError = asApiError(caught)
        setError(apiError)
        throw apiError
      }
    },
    [challengeId, loadMe],
  )

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } catch {
      // Always clear local auth state even if the server call fails.
    }
    setMe(null)
    setChallengeId(null)
    setError(null)
    setStatus('anonymous')
  }, [])

  const refresh = useCallback(async () => {
    await restore()
  }, [restore])

  const clearError = useCallback(() => setError(null), [])

  return (
    <AuthContext.Provider
      value={{ status, me, challengeId, notice, error, login, verifyMfa, logout, refresh, clearError }}
    >
      {children}
    </AuthContext.Provider>
  )
}
