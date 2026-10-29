import { render, screen } from '@testing-library/react'
import { Luggage } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { EmptyState } from './EmptyState'

describe('EmptyState', () => {
  it('shows title, message and action', () => {
    render(
      <EmptyState icon={Luggage} title="No trips yet" message="Plan your first trip." action={<button>New Trip</button>} />,
    )
    expect(screen.getByRole('heading', { name: 'No trips yet' })).toBeInTheDocument()
    expect(screen.getByText('Plan your first trip.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New Trip' })).toBeInTheDocument()
  })
})
