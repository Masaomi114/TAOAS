import { fireEvent, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useTripDraft } from '../../pages/tripDraftContext'
import { renderWithTripDraft } from '../../test/tripHost'
import { TripDraftPanel } from './TripDraftPanel'

/** Start a draft and let the assistant fill it, as a chat reply would. */
function Filled({ values }: { values: Record<string, string> }) {
  const draft = useTripDraft()
  useEffect(() => {
    const id = draft.startDraft()
    draft.mergeSuggestion(id, values, 0)
    // Run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <TripDraftPanel stage="draft" onReview={vi.fn()} />
}

describe('TripDraftPanel', () => {
  it('plans by hand: choosing a place selects it and opens review', () => {
    const onReview = vi.fn()
    renderWithTripDraft(<TripDraftPanel stage="start" onReview={onReview} />)
    expect(screen.getByRole('heading', { name: 'Plan by hand' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: /Ipoh/ }))
    expect(onReview).toHaveBeenCalledTimes(1)
  })

  it('shows what is known and asks to confirm a destination from the list', () => {
    renderWithTripDraft(<Filled values={{ origin: 'Kuala Lumpur', destination: 'Georgetown' }} />)
    expect(screen.getByText('Kuala Lumpur')).toBeInTheDocument()
    expect(screen.getByText('Georgetown (not confirmed)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Use George Town' }))
    expect(screen.getByText('George Town')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change destination' })).toBeInTheDocument()
  })

  it('says when the destination is not in the Malaysian list', () => {
    renderWithTripDraft(<Filled values={{ destination: 'Bali' }} />)
    expect(screen.getByRole('note')).toHaveTextContent('“Bali” is not in the Malaysian destination list')
    expect(screen.getByRole('button', { name: 'Review trip details' })).toBeEnabled()
  })
})
