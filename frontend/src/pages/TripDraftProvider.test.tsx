import { act, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import userEvent from '@testing-library/user-event'
import { Link } from 'react-router'
import { Route } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { OTHER_TEST_USER, renderWithTripDraft } from '../test/tripHost'
import { useTripDraft, type TripDraftApi } from './tripDraftContext'

/** The latest API the probe saw, so tests can call it inside act(). */
const latest: { api?: TripDraftApi } = {}
function remember(api: TripDraftApi) {
  latest.api = api
}

function Probe({ label }: { label: string }) {
  const draft = useTripDraft()
  useEffect(() => remember(draft), [draft])
  return (
    <div>
      <p>{label}</p>
      <p data-testid="active">{draft.activeId ?? 'none'}</p>
      <p data-testid="origin">{draft.fields.origin}</p>
      <p data-testid="budget">{draft.fields.budget === '' ? '(empty)' : draft.fields.budget}</p>
      <p data-testid="travellers">{draft.fields.travellers}</p>
      <p data-testid="suggestions">{JSON.stringify(draft.suggestions)}</p>
      <Link to={label === 'Assistant' ? '/trips/new' : '/destination'}>Switch page</Link>
    </div>
  )
}

function api(): TripDraftApi {
  if (!latest.api) throw new Error('Probe has not rendered')
  return latest.api
}

function renderPair() {
  return renderWithTripDraft(<Probe label="Assistant" />, {
    extraRoutes: <Route path="/trips/new" element={<Probe label="Trip form" />} />,
  })
}

describe('TripDraftProvider', () => {
  it('refuses to work without the provider instead of inventing a draft', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Probe label="Alone" />)).toThrow(/TripDraftProvider/)
    quiet.mockRestore()
  })

  it('starts a draft on the first manual edit and keeps it across the two pages', async () => {
    renderPair()
    expect(screen.getByTestId('active')).toHaveTextContent('none')
    act(() => {
      api().setManual('origin', 'Kuala Lumpur')
      api().setManual('budget', '0')
    })
    expect(screen.getByTestId('active')).not.toHaveTextContent('none')
    await userEvent.click(screen.getByRole('link', { name: 'Switch page' }))
    expect(screen.getByText('Trip form')).toBeInTheDocument()
    expect(screen.getByTestId('origin')).toHaveTextContent('Kuala Lumpur')
    expect(screen.getByTestId('budget')).toHaveTextContent('0')
    await userEvent.click(screen.getByRole('link', { name: 'Switch page' }))
    expect(screen.getByText('Assistant')).toBeInTheDocument()
    expect(screen.getByTestId('origin')).toHaveTextContent('Kuala Lumpur')
  })

  it('keeps one draft per chat and applies a late reply only to its own chat', () => {
    renderPair()
    let sentAt = 0
    act(() => {
      api().startDraft('chat-a')
    })
    sentAt = api().revision
    act(() => {
      api().startDraft('chat-b')
      api().setManual('origin', 'Ipoh')
    })
    // The reply to chat A arrives while chat B is open.
    act(() => api().mergeSuggestion('chat-a', { origin: 'Johor Bahru', budget: '900' }, sentAt))
    expect(screen.getByTestId('active')).toHaveTextContent('chat-b')
    expect(screen.getByTestId('origin')).toHaveTextContent('Ipoh')
    expect(screen.getByTestId('budget')).toHaveTextContent('(empty)')

    act(() => {
      expect(api().activate('chat-a')).toBe(true)
    })
    expect(screen.getByTestId('origin')).toHaveTextContent('Johor Bahru')
    expect(screen.getByTestId('budget')).toHaveTextContent('900')
  })

  it('keeps what the user typed or cleared when an older reply arrives (V01-15)', () => {
    renderPair()
    act(() => {
      api().startDraft('chat-a')
    })
    act(() => api().mergeSuggestion('chat-a', { travellers: '2', budget: '1200' }, 0))
    const sentAt = api().revision
    act(() => {
      api().setManual('travellers', '3')
      api().setManual('budget', '')
    })
    act(() => api().mergeSuggestion('chat-a', { travellers: '4', budget: '1500' }, sentAt))
    expect(screen.getByTestId('travellers')).toHaveTextContent('3')
    expect(screen.getByTestId('budget')).toHaveTextContent('(empty)')
    // Different values for hand-set fields wait for a decision.
    expect(screen.getByTestId('suggestions')).toHaveTextContent('{"travellers":"4","budget":"1500"}')
    act(() => api().acceptSuggestion('travellers'))
    expect(screen.getByTestId('travellers')).toHaveTextContent('4')
  })

  it('ignores a reply sent before the user cleared the draft', () => {
    renderPair()
    act(() => {
      api().startDraft('chat-a')
      api().setManual('origin', 'Ipoh')
    })
    const sentAt = api().revision
    act(() => api().clear())
    act(() => api().mergeSuggestion('chat-a', { origin: 'Kuala Lumpur' }, sentAt))
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement()
    expect(screen.getByTestId('travellers')).toHaveTextContent('1')
  })

  it('locks a consumed draft: no late reply, no reopening, a new id for a new start', () => {
    renderPair()
    act(() => {
      api().startDraft('chat-a')
      api().setManual('origin', 'Ipoh')
    })
    act(() => api().consume('chat-a'))
    expect(screen.getByTestId('active')).toHaveTextContent('none')
    act(() => api().mergeSuggestion('chat-a', { destination: 'Penang' }, 99))
    expect(api().getDraft('chat-a')?.values.destination).toBe('')
    let reopened = true
    act(() => {
      reopened = api().activate('chat-a')
    })
    expect(reopened).toBe(false)
    let newId = ''
    act(() => {
      newId = api().startDraft('chat-a')
    })
    expect(newId).not.toBe('chat-a')
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement()
  })

  it('never shows one account the drafts of another', () => {
    const { host } = renderPair()
    act(() => {
      api().startDraft('chat-a')
      api().setManual('origin', 'Ipoh')
    })
    act(() => host.setUser(OTHER_TEST_USER))
    expect(screen.getByTestId('active')).toHaveTextContent('none')
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement()
    expect(api().getDraft('chat-a')).toBeUndefined()
  })
})
