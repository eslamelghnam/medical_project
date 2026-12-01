import { useAuth } from '../auth/useAuth'
import { usePlatformResource } from './usePlatformResource'
import { clinicApi } from '../lib/clinicApi'
import { formatDateTime, tenantToday } from '../lib/dateTime'

/**
 * Clinic identity is server-owned. Nothing here falls back to a hardcoded name,
 * branch, code or date; unavailable values stay hidden in the UI.
 */
export function useClinicIdentity() {
  const { me } = useAuth()
  const settingsResource = usePlatformResource(() => clinicApi.getSettings(), 'clinic-identity-settings')
  const branchesResource = usePlatformResource(
    () => clinicApi.listBranches({ pageSize: 100 }),
    'clinic-identity-branches',
    settingsResource.state.status === 'ready',
  )

  const settings = settingsResource.state.data ?? null
  const branches = branchesResource.state.data?.items ?? []
  const membershipBranchId = me?.memberships[0]?.branchId ?? null
  const branch =
    branches.find((item) => item.id === membershipBranchId && item.status === 'active') ??
    branches.find((item) => item.isMain && item.status === 'active') ??
    null
  const timezone = settings?.profile.timezone ?? null

  return {
    clinicName: settings?.profile.displayName ?? null,
    branchLabel: branch?.name ?? null,
    branchCode: branch?.code ?? null,
    timezone,
    todayLabel: formatDateTime(tenantToday(timezone), 'UTC'),
  }
}
