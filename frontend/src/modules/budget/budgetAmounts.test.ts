import { describe, expect, it } from 'vitest'
import { budgetValueFor, toCents } from './budgetAmounts'

describe('budget amounts', () => {
  it('keeps the original total through repeated mode and adult count changes', () => {
    const draft = { value: '200', mode: 'total' as const }
    expect(budgetValueFor(draft, 'per_person', 3)).toBe('66.67')
    expect(budgetValueFor(draft, 'total', 3)).toBe('200')
    expect(budgetValueFor(draft, 'per_person', 4)).toBe('50.00')
    expect(budgetValueFor({ value: '66.67', mode: 'per_person' }, 'total', 3)).toBe('200.01')
  })

  it('rounds half up and rejects invalid or empty amounts', () => {
    expect(toCents('1.005')).toBe(101)
    expect(toCents('0')).toBe(0)
    expect(toCents('-1')).toBeNull()
    expect(toCents('')).toBeNull()
    expect(budgetValueFor({ value: '10', mode: 'total' }, 'per_person', 0)).toBe('')
  })
})
