import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EstimatedBadge } from './EstimatedBadge'

describe('EstimatedBadge', () => {
  it('shows "Estimated" with its source when is_estimate is true', () => {
    render(<EstimatedBadge isEstimate source="Example fares (stub)" />)
    expect(screen.getByText('Estimated')).toBeInTheDocument()
    expect(screen.getByTitle('Estimated from Example fares (stub)')).toBeInTheDocument()
  })

  it('shows nothing when is_estimate is false', () => {
    const { container } = render(<EstimatedBadge isEstimate={false} source="user_input" />)
    expect(container).toBeEmptyDOMElement()
  })
})
