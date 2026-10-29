import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LoadingState } from './LoadingState'

describe('LoadingState', () => {
  it('announces loading with skeleton rows', () => {
    render(<LoadingState label="Loading trips" />)
    expect(screen.getByRole('status', { name: 'Loading trips' })).toBeInTheDocument()
  })

  it('can show a spinner with a visible label', () => {
    render(<LoadingState variant="spinner" label="Loading itinerary" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading itinerary')
  })
})
