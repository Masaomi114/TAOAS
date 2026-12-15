/**
 * Where /trips/new was opened from, so its Back and Cancel return there.
 *
 * The page that links to /trips/new passes this as router state, with the
 * draft to review when it has one:
 *   <Link to="/trips/new" state={newTripState('trips')}>
 *   navigate('/trips/new', { state: newTripState('assistant', draftId) })
 * A deep link without state goes back to My trips.
 */
export type TripCreateOrigin = 'assistant' | 'trips'

/** Router state that marks where the new-trip form was opened from. */
export function newTripState(from: TripCreateOrigin, draftId?: string): { from: TripCreateOrigin; draftId?: string } {
  return draftId ? { from, draftId } : { from }
}

/** Which page opened /trips/new, or null for a direct link. */
export function tripCreateFrom(state: unknown): TripCreateOrigin | null {
  const from = typeof state === 'object' && state !== null ? (state as { from?: unknown }).from : undefined
  return from === 'assistant' || from === 'trips' ? from : null
}

/** The draft /trips/new was opened for (e.g. the active chat's), if the state names one. */
export function tripCreateDraftId(state: unknown): string | null {
  const draftId = typeof state === 'object' && state !== null ? (state as { draftId?: unknown }).draftId : undefined
  return typeof draftId === 'string' && draftId !== '' ? draftId : null
}

/** An older page's one-time `prefill` hand-over, if any (read with tripInfoToDraftValues). */
export function tripCreatePrefill(state: unknown): unknown {
  return typeof state === 'object' && state !== null ? (state as { prefill?: unknown }).prefill : undefined
}

/** Where Back and Cancel on /trips/new go, read from the router state. */
export function tripCreateReturn(state: unknown): { to: string; label: string } {
  const from = typeof state === 'object' && state !== null ? (state as { from?: unknown }).from : undefined
  if (from === 'assistant') {
    return { to: '/destination', label: 'Travel assistant' }
  }
  return { to: '/trips', label: 'My trips' }
}

/**
 * Router state for the first visit to a trip right after it was created, so
 * the trip's Destination page can say "Trip saved" once:
 *   navigate(`/trips/${trip.id}/destination`, { replace: true, state: tripCreatedState() })
 */
export function tripCreatedState(): { tripCreated: true } {
  return { tripCreated: true }
}

/** True when the router state says the trip was just created. */
export function wasTripJustCreated(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { tripCreated?: unknown }).tripCreated === true
}
