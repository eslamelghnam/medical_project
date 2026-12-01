import { createContext } from 'react'
import type { AppRoute } from '../appRoutes'
import type { ApiError } from '../lib/authApi'
import type { LoginOutcome, Me } from './types'

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated' | 'mfa_required'

export type AuthContextValue = {
  status: AuthStatus
  me: Me | null
  challengeId: string | null
  notice: string | null
  error: ApiError | null
  login: (identifier: string, password: string) => Promise<LoginOutcome>
  verifyMfa: (secret: string, challenge?: string) => Promise<{ status: 'ok'; me: Me; landing: AppRoute }>
  logout: () => Promise<void>
  refresh: () => Promise<void>
  clearError: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
