import { fireEvent, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { describe, expect, it } from 'vitest'
import { renderWithTripDraft } from '../test/tripHost'
import { DraftSuggestions } from './DraftSuggestions'
import { useTripDraft } from './tripDraftContext'

/** The user typed a budget, then the assistant proposed another one. */
function Conflict() {
  const draft = useTripDraft()
  useEffect(() => {
    const id = draft.startDraft()
    draft.setManual('budget', '1200')
    draft.mergeSuggestion(id, { budget: '2000', destination: 'Langkawi' }, Number.MAX_SAFE_INTEGER)
    // Run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <>
      <p data-testid="budget">{draft.fields.budget}</p>
      <DraftSuggestions />
    </>
  )
}

describe('DraftSuggestions', () => {
  it('shows nothing without a pending suggestion', () => {
    const { container } = renderWithTripDraft(<DraftSuggestions />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lets the user take the suggested value', () => {
    renderWithTripDraft(<Conflict />)
    expect(screen.getByTestId('budget')).toHaveTextContent('1200')
    expect(screen.getByRole('region', { name: 'Suggestions from the assistant' })).toHaveTextContent('Budget limit: 2000')
    expect(screen.queryByText(/Langkawi/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Use 2000 for Budget limit' }))
    expect(screen.getByTestId('budget')).toHaveTextContent('2000')
    expect(screen.queryByRole('region', { name: 'Suggestions from the assistant' })).not.toBeInTheDocument()
  })

  it('lets the user keep their own value', () => {
    renderWithTripDraft(<Conflict />)
    fireEvent.click(screen.getByRole('button', { name: 'Keep my Budget limit' }))
    expect(screen.getByTestId('budget')).toHaveTextContent('1200')
    expect(screen.queryByRole('region', { name: 'Suggestions from the assistant' })).not.toBeInTheDocument()
  })
})
