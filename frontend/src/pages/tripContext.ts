import { useOutletContext } from 'react-router'
import type { TripRead } from '../api/client'

/** What TripDetailPage passes to the module page shown below it. */
export interface TripOutletContext {
  trip: TripRead
}

/**
 * Get the trip whose module page is open, without loading it again.
 * Use it at the top of a module page:
 *   const trip = useCurrentTrip()
 */
export function useCurrentTrip(): TripRead {
  return useOutletContext<TripOutletContext>().trip
}
