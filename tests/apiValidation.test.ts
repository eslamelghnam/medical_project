import { describe, expect, it } from 'vitest'
import { ensureList } from '../src/lib/apiValidation'

describe('ensureList', () => {
  it('accepts clinical lists that omit total and derives it from the returned page', () => {
    const result = ensureList<{ id: string }>({ items: [{ id: 'a' }, { id: 'b' }], page: 1, pageSize: 50 })

    expect(result.items).toHaveLength(2)
    expect(result.total).toBe(2)
    expect(result.page).toBe(1)
    expect(result.pageSize).toBe(50)
  })

  it('keeps an explicit total when the server provides one', () => {
    expect(ensureList<{ id: string }>({ items: [], total: 9, page: 2, pageSize: 5 }).total).toBe(9)
  })

  it('still rejects malformed item arrays', () => {
    expect(() => ensureList({ items: 'not-an-array', total: 0 })).toThrow('استجابة غير صالحة من الخادم')
  })
})
