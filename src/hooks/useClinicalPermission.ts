import { useMemo } from 'react'
import { useAuth } from '../auth/useAuth'

/** Permissions come only from the server's /auth/me response. */
export function useClinicalPermission(permission: string | readonly string[]): boolean {
  const { me } = useAuth()
  const granted = me?.permissions?.tenantPermissions ?? []
  const grantedKey = granted.join(',')
  const requestedKey = typeof permission === 'string' ? permission : permission.join(',')

  return useMemo(() => {
    if (!requestedKey) return false
    const allowed = grantedKey ? grantedKey.split(',') : []
    return requestedKey.split(',').some((item) => allowed.includes(item))
  }, [grantedKey, requestedKey])
}
