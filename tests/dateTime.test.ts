import { describe, expect, it } from 'vitest'
import { formatDateTime, isDateOnly, tenantToday } from '../src/lib/dateTime'

describe('tenant-aware date handling (M-10)', () => {
  it('computes the calendar day in the tenant zone, not the browser zone', () => {
    const midnightUtc = new Date('2026-03-08T23:30:00.000Z')
    expect(tenantToday('Pacific/Auckland', midnightUtc)).toBe('2026-03-09')
    expect(tenantToday('America/Los_Angeles', midnightUtc)).toBe('2026-03-08')
    expect(tenantToday('Asia/Riyadh', midnightUtc)).toBe('2026-03-09')
  })

  it('handles a DST boundary without losing the tenant day', () => {
    const beforeDst = new Date('2026-03-08T09:30:00.000Z')
    const afterDst = new Date('2026-03-08T10:30:00.000Z')
    expect(tenantToday('America/Los_Angeles', beforeDst)).toBe('2026-03-08')
    expect(tenantToday('America/Los_Angeles', afterDst)).toBe('2026-03-08')
    expect(formatDateTime(afterDst.toISOString(), 'America/Los_Angeles')).toMatch(/3:30/)
  })

  it('treats date-only strings as calendar dates and never shifts them', () => {
    expect(isDateOnly('2026-03-08')).toBe(true)
    expect(isDateOnly('2026-03-08T00:00:00.000Z')).toBe(false)
    const dateOnly = formatDateTime('2026-03-08', 'Pacific/Auckland')
    expect(dateOnly).not.toContain(':')
    expect(dateOnly).toContain('2026')
    expect(dateOnly).toBe(formatDateTime('2026-03-08', 'UTC'))
  })

  it('falls back to the browser only for a missing or invalid timezone', () => {
    const instant = new Date('2026-03-08T12:00:00.000Z')
    const browser = tenantToday(null, instant)
    expect(tenantToday('Not/AZone', instant)).toBe(browser)
    expect(tenantToday('Pacific/Auckland', instant)).not.toBe(browser)
  })
})
