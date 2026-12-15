/**
 * The latest budget calculation for the open trip.
 *
 * Pure functions only; pages/tripContext.ts holds the state in TripDetailPage
 * so it survives switching sections and is dropped when the user leaves the
 * trip, opens another trip, or the account changes.
 *
 * Phases:
 *   idle ──edit──▶ dirty ──begin──▶ pending ──resolve──▶ ready
 *                    ▲                 │ reject
 *                    └──── edit ◀── error
 * Any edit clears the shown estimate and forgets the pending request, even if
 * the text is changed back. A result is accepted only for the request that is
 * still pending, the same account and trip, and the same trip details and
 * prices it was asked for. Late or mismatched results are ignored.
 */
import type { BudgetEstimate, EstimateRequest, TripRead } from '../api/client'

export type TransportMode = NonNullable<EstimateRequest['transport_mode']>

/** What the user entered on the budget page, as typed. */
export interface BudgetInputs {
  /** '' until the user picks one. */
  transport_mode: TransportMode | ''
  /** Total return transport price for everyone. */
  transport_price: string
  accommodation_price_per_night: string
}

export type BudgetPhase = 'idle' | 'dirty' | 'pending' | 'ready' | 'error'

export interface BudgetResult {
  /** Which trip details and prices this estimate was calculated for. */
  inputKey: string
  estimate: BudgetEstimate
}

export interface TripBudgetState {
  ownerId: number
  tripId: number
  tripKey: string
  inputs: BudgetInputs
  phase: BudgetPhase
  lastResult: BudgetResult | null
  /** The request whose answer is still wanted, or null. */
  pendingId: number | null
  /** The input key the pending request was sent with. */
  pendingInputKey: string | null
  /** The highest request id seen, so older ids are refused. */
  lastRequestId: number
  /** The message of the last failed request (phase "error"). */
  error: string | null
}

/** Identifies one request; pass it back to resolve or reject. */
export interface BudgetTicket {
  requestId: number
  ownerId: number
  tripId: number
  tripKey: string
  inputKey: string
}

export type BudgetAction =
  | { type: 'setInputs'; inputs: Partial<BudgetInputs> }
  | { type: 'begin'; requestId: number }
  | { type: 'resolve'; ticket: BudgetTicket; estimate: BudgetEstimate }
  | { type: 'reject'; ticket: BudgetTicket; message: string }
  | { type: 'tripChanged'; trip: TripRead }

export const EMPTY_BUDGET_INPUTS: BudgetInputs = {
  transport_mode: '',
  transport_price: '',
  accommodation_price_per_night: '',
}

/** The trip details an estimate depends on, in a fixed order. */
export function tripKeyOf(trip: TripRead): string {
  return JSON.stringify([
    trip.origin,
    trip.destination,
    trip.start_date,
    trip.end_date,
    trip.travellers,
    trip.budget,
    trip.currency,
    trip.updated_at,
  ])
}

/** "120.50" and " 120.5 " are the same price; text that is not a number stays as typed. */
export function normalizePrice(raw: string): string {
  const text = raw.trim()
  if (text === '') return ''
  const value = Number(text)
  return Number.isFinite(value) ? String(value) : text
}

/** The trip details plus the transport mode and prices. */
export function inputKeyOf(tripKey: string, inputs: BudgetInputs): string {
  return JSON.stringify([
    tripKey,
    inputs.transport_mode,
    normalizePrice(inputs.transport_price),
    normalizePrice(inputs.accommodation_price_per_night),
  ])
}

export function createBudgetState(ownerId: number, trip: TripRead, inputs: BudgetInputs = EMPTY_BUDGET_INPUTS): TripBudgetState {
  return {
    ownerId,
    tripId: trip.id,
    tripKey: tripKeyOf(trip),
    inputs: { ...inputs },
    phase: 'idle',
    lastResult: null,
    pendingId: null,
    pendingInputKey: null,
    lastRequestId: 0,
    error: null,
  }
}

/** The ticket for a new request with this id, from the state it will be sent from. */
export function ticketFor(state: TripBudgetState, requestId: number): BudgetTicket {
  return {
    requestId,
    ownerId: state.ownerId,
    tripId: state.tripId,
    tripKey: state.tripKey,
    inputKey: inputKeyOf(state.tripKey, state.inputs),
  }
}

function matchesPending(state: TripBudgetState, ticket: BudgetTicket): boolean {
  return (
    state.pendingId !== null &&
    ticket.requestId === state.pendingId &&
    ticket.ownerId === state.ownerId &&
    ticket.tripId === state.tripId &&
    ticket.tripKey === state.tripKey &&
    ticket.inputKey === state.pendingInputKey &&
    ticket.inputKey === inputKeyOf(state.tripKey, state.inputs)
  )
}

export function budgetReducer(state: TripBudgetState, action: BudgetAction): TripBudgetState {
  switch (action.type) {
    case 'setInputs':
      return {
        ...state,
        inputs: { ...state.inputs, ...action.inputs },
        phase: 'dirty',
        lastResult: null,
        pendingId: null,
        pendingInputKey: null,
        error: null,
      }
    case 'begin':
      if (action.requestId <= state.lastRequestId) return state
      return {
        ...state,
        phase: 'pending',
        pendingId: action.requestId,
        pendingInputKey: inputKeyOf(state.tripKey, state.inputs),
        lastRequestId: action.requestId,
        error: null,
      }
    case 'resolve':
      if (!matchesPending(state, action.ticket)) return state
      return {
        ...state,
        phase: 'ready',
        lastResult: { inputKey: action.ticket.inputKey, estimate: action.estimate },
        pendingId: null,
        pendingInputKey: null,
        error: null,
      }
    case 'reject':
      if (!matchesPending(state, action.ticket)) return state
      return { ...state, phase: 'error', pendingId: null, pendingInputKey: null, error: action.message }
    case 'tripChanged': {
      if (action.trip.id !== state.tripId) return state
      const tripKey = tripKeyOf(action.trip)
      if (tripKey === state.tripKey) return state
      const hasInputs = Object.values(state.inputs).some((value) => value !== '')
      return {
        ...state,
        tripKey,
        phase: hasInputs ? 'dirty' : 'idle',
        lastResult: null,
        pendingId: null,
        pendingInputKey: null,
        error: null,
      }
    }
  }
}

/** The estimate to show, or null when there is none for the current trip and prices. */
export function validEstimateOf(state: TripBudgetState): BudgetEstimate | null {
  const result = state.lastResult
  if (state.phase !== 'ready' || result === null) return null
  return result.inputKey === inputKeyOf(state.tripKey, state.inputs) ? result.estimate : null
}

/** The POST /api/budget/estimate body for these inputs. Empty prices are left out. */
export function toEstimateRequest(tripId: number, inputs: BudgetInputs): EstimateRequest {
  const price = (raw: string) => (raw.trim() === '' ? null : Number(raw))
  return {
    trip_id: tripId,
    transport_mode: inputs.transport_mode === '' ? null : inputs.transport_mode,
    transport_price: price(inputs.transport_price),
    accommodation_price_per_night: price(inputs.accommodation_price_per_night),
  }
}
