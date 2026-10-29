import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DateField } from './DateField'

describe('DateField', () => {
  it('renders a labelled date input with an ISO value', () => {
    render(<DateField label="Start date" value="2026-11-01" onChange={() => {}} error="Too early" />)
    const input = screen.getByLabelText('Start date')
    expect(input).toHaveAttribute('type', 'date')
    expect(input).toHaveValue('2026-11-01')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })
})
