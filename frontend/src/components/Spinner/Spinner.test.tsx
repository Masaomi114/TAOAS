import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Spinner } from './Spinner'

describe('Spinner', () => {
  it('is announced when it has a label', () => {
    render(<Spinner label="Loading trips" />)
    expect(screen.getByRole('status', { name: 'Loading trips' })).toBeInTheDocument()
  })

  it('is hidden from screen readers without a label', () => {
    const { container } = render(<Spinner />)
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
  })
})
