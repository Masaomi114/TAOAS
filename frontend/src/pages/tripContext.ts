import { useMemo, useReducer, useRef } from 'react'
import { useOutletContext } from 'react-router'
import type { BudgetEstimate, TripRead } from '../api/client'
import {
  budgetReducer,
  createBudgetState,
  tripKeyOf,
  ticketFor,
  validEstimateOf,
  type BudgetInputs,
  type BudgetPhase,
  type BudgetTicket,
  type TripBudgetState,
} from '../lib/tripBudget'

/**
 * The latest budget calculation of the open trip, shared by its sections.
 * M2 (Budget) edits and calculates; other sections only read `validEstimate`.
 */
export interface TripBudgetApi {
  inputs: BudgetInputs
  phase: BudgetPhase
  /** The estimate for the current trip details and prices, or null. Never an older one. */
  validEstimate: BudgetEstimate | null
  /** The message of the last failed calculation. */
  error: string | null
  /** Change what the user entered; any change clears the estimate. */
  setInputs: (inputs: Partial<BudgetInputs>) => void
  /** Mark a calculation as sent. Keep the ticket for resolve or reject. */
  begin: () => BudgetTicket
  /** The answer arrived; ignored unless it is still the one wanted. */
  resolve: (ticket: BudgetTicket, estimate: BudgetEstimate) => void
  /** The request failed; ignored unless it is still the one wanted. Inputs are kept. */
  reject: (ticket: BudgetTicket, message: string) => void
}

/** What TripDetailPage passes to the section page shown below it. */
export interface TripOutletContext {
  editRevision?: number
  trip: TripRead
  budget: TripBudgetApi
  updateTrip: (trip: TripRead) => void
}

/** Publish a successful trip update to the current trip frame. */
export function useUpdateCurrentTrip(): (trip: TripRead) => void {
  return useOutletContext<TripOutletContext>().updateTrip
}

/**
 * Get the trip whose section page is open, without loading it again.
 * Use it at the top of a section page:
 *   const trip = useCurrentTrip()
 */
export function useCurrentTrip(): TripRead {
  return useOutletContext<TripOutletContext>().trip
}

/** Successful edits made through the shared trip header. */
export function useTripEditRevision(): number {
  return useOutletContext<TripOutletContext>().editRevision ?? 0
}

/**
 * The budget calculation of the open trip:
 *   const budget = useTripBudget()
 *   const ticket = budget.begin()
 *   apiPost(...).then((estimate) => budget.resolve(ticket, estimate), (error) => budget.reject(ticket, error.message))
 * Throws when the page is not inside TripDetailPage (or the test host), so a
 * missing parent never shows a made-up estimate.
 */
export function useTripBudget(): TripBudgetApi {
  const context = useOutletContext<Partial<TripOutletContext> | undefined>()
  if (!context?.budget) {
    throw new Error('useTripBudget() needs the trip page (or renderInTripHost in tests) around it.')
  }
  return context.budget
}

/**
 * Holds the budget state for one account and one trip. TripDetailPage calls
 * it once the trip has loaded, in a component keyed by account and trip id,
 * so another trip or account always starts empty.
 */
export function useTripBudgetState(ownerId: number, trip: TripRead, initial?: TripBudgetState): TripBudgetApi {
  const [state, dispatch] = useReducer(budgetReducer, initial ?? createBudgetState(ownerId, trip))
  const lastRequestId = useRef(initial?.lastRequestId ?? 0)

  // The trip was saved again (for example new dates): older estimates no longer apply.
  if (trip.id === state.tripId && tripKeyOf(trip) !== state.tripKey) {
    dispatch({ type: 'tripChanged', trip })
  }

  return useMemo<TripBudgetApi>(
    () => ({
      inputs: state.inputs,
      phase: state.phase,
      validEstimate: validEstimateOf(state),
      error: state.error,
      setInputs: (inputs) => dispatch({ type: 'setInputs', inputs }),
      begin: () => {
        lastRequestId.current += 1
        const requestId = lastRequestId.current
        dispatch({ type: 'begin', requestId })
        return ticketFor(state, requestId)
      },
      resolve: (ticket, estimate) => dispatch({ type: 'resolve', ticket, estimate }),
      reject: (ticket, message) => dispatch({ type: 'reject', ticket, message }),
    }),
    [state],
  )
}
