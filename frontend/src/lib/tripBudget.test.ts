import { describe, expect, it } from 'vitest'
import type { BudgetEstimate, TripRead } from '../api/client'
import {
  budgetReducer,
  createBudgetState,
  inputKeyOf,
  normalizePrice,
  ticketFor,
  toEstimateRequest,
  tripKeyOf,
  validEstimateOf,
  type TripBudgetState,
} from './tripBudget'

const TRIP: TripRead = {
  id: 7,
  user_id: 41,
  origin: 'Kuala Lumpur',
  destination: 'Penang',
  start_date: '2026-12-18',
  end_date: '2026-12-20',
  travellers: 2,
  budget: 1200,
  currency: 'MYR',
  interests: [],
  request_text: null,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
}

/** Only the fields these tests read; the rest of BudgetEstimate is irrelevant here. */
const estimate = (total: number) => ({ total, budget: 1200 }) as unknown as BudgetEstimate

function priced(transport: string, nightly: string): TripBudgetState {
  return budgetReducer(createBudgetState(41, TRIP), {
    type: 'setInputs',
    inputs: { transport_mode: 'bus', transport_price: transport, accommodation_price_per_night: nightly },
  })
}

function begin(state: TripBudgetState, requestId: number) {
  const next = budgetReducer(state, { type: 'begin', requestId })
  return { state: next, ticket: ticketFor(state, requestId) }
}

describe('keys', () => {
  it('normalises prices but keeps text that is not a number', () => {
    expect(normalizePrice(' 120.50 ')).toBe('120.5')
    expect(normalizePrice('')).toBe('')
    expect(normalizePrice('12a')).toBe('12a')
  })

  it('changes the trip key when any estimate-relevant field changes', () => {
    const base = tripKeyOf(TRIP)
    expect(tripKeyOf({ ...TRIP, travellers: 3 })).not.toBe(base)
    expect(tripKeyOf({ ...TRIP, updated_at: '2026-12-16T00:00:00Z' })).not.toBe(base)
    expect(tripKeyOf({ ...TRIP, interests: ['food'] })).toBe(base)
  })

  it('treats equal prices as the same input', () => {
    const key = tripKeyOf(TRIP)
    expect(inputKeyOf(key, { transport_mode: 'bus', transport_price: '120.0', accommodation_price_per_night: '60' })).toBe(
      inputKeyOf(key, { transport_mode: 'bus', transport_price: '120', accommodation_price_per_night: '60.00' }),
    )
  })
})

describe('budgetReducer', () => {
  it('goes idle → dirty → pending → ready', () => {
    const idle = createBudgetState(41, TRIP)
    expect(idle.phase).toBe('idle')
    const dirty = priced('120', '60')
    expect(dirty.phase).toBe('dirty')
    const { state: pending, ticket } = begin(dirty, 1)
    expect(pending.phase).toBe('pending')
    expect(pending.pendingId).toBe(1)
    const ready = budgetReducer(pending, { type: 'resolve', ticket, estimate: estimate(600) })
    expect(ready.phase).toBe('ready')
    expect(validEstimateOf(ready)?.total).toBe(600)
  })

  it('clears the estimate on any edit, even when the text is changed back', () => {
    const { state, ticket } = begin(priced('120', '60'), 1)
    const ready = budgetReducer(state, { type: 'resolve', ticket, estimate: estimate(600) })
    const edited = budgetReducer(ready, { type: 'setInputs', inputs: { transport_price: '150' } })
    expect(validEstimateOf(edited)).toBeNull()
    const changedBack = budgetReducer(edited, { type: 'setInputs', inputs: { transport_price: '120' } })
    expect(changedBack.phase).toBe('dirty')
    expect(validEstimateOf(changedBack)).toBeNull()
  })

  it('ignores the answer to a request made before an edit', () => {
    const { state, ticket } = begin(priced('120', '60'), 1)
    const edited = budgetReducer(state, { type: 'setInputs', inputs: { transport_price: '150' } })
    expect(edited.pendingId).toBeNull()
    expect(budgetReducer(edited, { type: 'resolve', ticket, estimate: estimate(600) })).toBe(edited)
    expect(budgetReducer(edited, { type: 'reject', ticket, message: 'late' })).toBe(edited)
  })

  it('takes only the newest of two requests, whatever order they return in', () => {
    const first = begin(priced('120', '60'), 1)
    const second = begin(first.state, 2)
    // The newer answer arrives first, then the older one.
    const afterNew = budgetReducer(second.state, { type: 'resolve', ticket: second.ticket, estimate: estimate(700) })
    const afterOld = budgetReducer(afterNew, { type: 'resolve', ticket: first.ticket, estimate: estimate(600) })
    expect(validEstimateOf(afterOld)?.total).toBe(700)
  })

  it('refuses an older request id', () => {
    const { state } = begin(priced('120', '60'), 5)
    expect(budgetReducer(state, { type: 'begin', requestId: 3 })).toBe(state)
  })

  it('turns a failure of the current request into an error and keeps the inputs', () => {
    const { state, ticket } = begin(priced('120', '60'), 1)
    const failed = budgetReducer(state, { type: 'reject', ticket, message: 'Service unavailable' })
    expect(failed.phase).toBe('error')
    expect(failed.error).toBe('Service unavailable')
    expect(failed.inputs.transport_price).toBe('120')
    expect(validEstimateOf(failed)).toBeNull()
  })

  it('ignores a result for another account or another trip', () => {
    const { state, ticket } = begin(priced('120', '60'), 1)
    expect(budgetReducer(state, { type: 'resolve', ticket: { ...ticket, ownerId: 42 }, estimate: estimate(1) })).toBe(state)
    expect(budgetReducer(state, { type: 'resolve', ticket: { ...ticket, tripId: 8 }, estimate: estimate(1) })).toBe(state)
  })

  it('drops the estimate when the trip itself changes', () => {
    const { state, ticket } = begin(priced('120', '60'), 1)
    const ready = budgetReducer(state, { type: 'resolve', ticket, estimate: estimate(600) })
    const changed = budgetReducer(ready, { type: 'tripChanged', trip: { ...TRIP, travellers: 3, updated_at: '2026-12-16T00:00:00Z' } })
    expect(changed.phase).toBe('dirty')
    expect(validEstimateOf(changed)).toBeNull()
    // A different trip id is never applied to this state.
    expect(budgetReducer(ready, { type: 'tripChanged', trip: { ...TRIP, id: 8 } })).toBe(ready)
  })
})

describe('toEstimateRequest', () => {
  it('sends numbers for prices and leaves empty ones out', () => {
    expect(
      toEstimateRequest(7, { transport_mode: '', transport_price: '', accommodation_price_per_night: '60' }),
    ).toEqual({ trip_id: 7, transport_mode: null, transport_price: null, accommodation_price_per_night: 60 })
  })
})
