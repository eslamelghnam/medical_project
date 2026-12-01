import { ApiError } from './authApi'

export type ValidList<T> = {
  items: T[]
  total: number
  page?: number
  pageSize?: number
  counts?: Record<string, number>
}

/** Guards list responses so malformed payloads become visible errors, not empty screens. */
export function ensureList<T>(value: unknown): ValidList<T> {
  if (!value || typeof value !== 'object') throw invalidListResponse()
  const candidate = value as Partial<ValidList<T>>
  if (!Array.isArray(candidate.items)) throw invalidListResponse()
  // Some clinical list endpoints intentionally omit `total`; the visible page
  // is still a valid list, so derive a conservative total from the page size.
  const total = typeof candidate.total === 'number' ? candidate.total : candidate.items.length
  return { ...candidate, items: candidate.items, total }
}

function invalidListResponse(): ApiError {
  return new ApiError({
    status: 502,
    code: 'INVALID_API_RESPONSE',
    message: 'استجابة غير صالحة من الخادم. يُرجى المحاولة لاحقاً.',
  })
}
