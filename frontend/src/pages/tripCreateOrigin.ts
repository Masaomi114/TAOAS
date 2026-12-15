/**
 * Where /trips/new was opened from, so its Back and Cancel return there.
 *
 * The page that links to /trips/new passes this as router state:
 *   <Link to="/trips/new" state={newTripState('assistant')}>
 *   navigate('/trips/new', { state: { ...newTripState('assistant'), prefill } })
 * A deep link without state goes back to My trips.
 */
export type TripCreateOrigin = 'assistant' | 'trips'

/** Router state that marks where the new-trip form was opened from. */
export function newTripState(from: TripCreateOrigin): { from: TripCreateOrigin } {
  return { from }
}

/** Where Back and Cancel on /trips/new go, read from the router state. */
export function tripCreateReturn(state: unknown): { to: string; label: string } {
  const from = typeof state === 'object' && state !== null ? (state as { from?: unknown }).from : undefined
  if (from === 'assistant') {
    return { to: '/destination', label: 'Travel assistant' }
  }
  return { to: '/trips', label: 'My trips' }
}
