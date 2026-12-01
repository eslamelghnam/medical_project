export const inputClass =
  'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100'

import { formatDateTime } from '../../lib/dateTime'

export function formatLocal(iso: string | null | undefined, timeZone?: string | null): string {
  return formatDateTime(iso, timeZone)
}
