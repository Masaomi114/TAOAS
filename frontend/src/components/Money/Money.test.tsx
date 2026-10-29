import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { formatMoney } from '../../lib/format'
import { Money } from './Money'

describe('Money', () => {
  it('defaults to MYR with two decimals and thousands separators', () => {
    render(<Money amount={1234.5} />)
    expect(screen.getByText(/^MYR\s1,234\.50$/)).toBeInTheDocument()
  })

  it('uses the given currency', () => {
    render(<Money amount={80} currency="USD" />)
    expect(screen.getByText(/^USD\s80\.00$/)).toBeInTheDocument()
  })

  it('can show a plus sign for positive differences', () => {
    expect(formatMoney(50, 'MYR', true)).toMatch(/^\+MYR\s50\.00$/)
    expect(formatMoney(-50, 'MYR', true)).toMatch(/^-MYR\s50\.00$/)
  })

  it('falls back gracefully for an unknown currency code', () => {
    expect(formatMoney(12, 'NOT-A-CODE')).toBe('NOT-A-CODE 12.00')
  })
})
