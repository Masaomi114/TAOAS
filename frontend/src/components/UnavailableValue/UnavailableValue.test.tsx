import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { UnavailableValue } from './UnavailableValue'

describe('UnavailableValue', () => {
  it('shows "Unavailable" when the value is null', () => {
    render(<UnavailableValue value={null} />)
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
  })

  it('shows "Unavailable" when the status is "unavailable", even with a value', () => {
    render(<UnavailableValue value={0.5} status="unavailable" />)
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
    expect(screen.queryByText('0.5')).not.toBeInTheDocument()
  })

  it('shows the value when it is available', () => {
    render(<UnavailableValue value={0.82} status="available" format={(score) => `${score * 100}%`} />)
    expect(screen.getByText('82%')).toBeInTheDocument()
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument()
  })

  it('shows a value of 0 (zero is data, not missing data)', () => {
    render(<UnavailableValue value={0} />)
    expect(screen.getByText('0')).toBeInTheDocument()
  })

  it('uses the reason as a tooltip', () => {
    render(<UnavailableValue value={null} reason="No hotel data yet" />)
    expect(screen.getByTitle('No hotel data yet')).toBeInTheDocument()
  })
})
