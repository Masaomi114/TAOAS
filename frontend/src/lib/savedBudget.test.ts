import { describe, expect, it } from 'vitest'
import { ApiError, type BudgetEstimateSnapshot, type BudgetSummary, type TripRead } from '../api/client'
import { evaluateSavedEstimate, evaluateSavedTripBudget } from './savedBudget'

function makeTrip(overrides: Partial<TripRead> = {}): TripRead {
  return {
    id: 12,
    user_id: 5,
    origin: 'Kuala Lumpur',
    destination: 'Penang',
    start_date: '2027-01-08',
    end_date: '2027-01-10',
    travellers: 2,
    budget: 1500,
    currency: 'MYR',
    interests: ['heritage', 'local markets'],
    request_text: 'Heritage and hawker food',
    created_at: '2026-12-18T00:00:00Z',
    updated_at: '2026-12-18T00:00:00Z',
    ...overrides,
  }
}

function makeSnapshot(
  trip: TripRead,
  overrides: Partial<BudgetEstimateSnapshot> = {},
): BudgetEstimateSnapshot {
  return {
    estimate_id: 3,
    trip_id: trip.id,
    currency: trip.currency,
    budget: trip.budget,
    transport: {
      amount: 240,
      amount_status: 'available',
      is_estimate: false,
      source: 'user_input',
      retrieved_at: '2026-12-18T01:00:00Z',
      details: 'Round-trip train for 2 travellers',
    },
    accommodation: {
      nights: 2,
      rooms: 1,
      price_per_night: 180,
      price_per_night_status: 'available',
      amount: 360,
      amount_status: 'available',
      location: null,
      location_status: 'unavailable',
      is_estimate: false,
      source: 'user_input',
      retrieved_at: '2026-12-18T01:00:00Z',
    },
    total: 600,
    total_status: 'available',
    difference: 900,
    difference_status: 'available',
    over_budget: false,
    over_budget_status: 'available',
    is_estimate: false,
    estimated_at: '2026-12-18T01:00:00Z',
    input_snapshot: {
      trip: {
        id: trip.id,
        origin: trip.origin,
        destination: trip.destination,
        start_date: trip.start_date,
        end_date: trip.end_date,
        travellers: trip.travellers,
        budget: trip.budget,
        currency: trip.currency,
        interests: trip.interests,
        request_text: trip.request_text ?? null,
        timezone: 'Asia/Kuala_Lumpur',
        updated_at: '2026-12-18T00:00:00Z',
      },
      transport_mode: 'train',
      transport_price: 240,
      accommodation_price_per_night: 180,
      rooms: 1,
    },
    calculation_version: 'v1',
    ...overrides,
  }
}

function makeSummary(trip: TripRead, overrides: Partial<BudgetSummary> = {}): BudgetSummary {
  return {
    trip_id: trip.id,
    currency: trip.currency,
    total_income: 0,
    total_expenses: 125,
    travel_expenses: 25,
    accommodation_expenses: 0,
    other_expenses: 100,
    travel_remaining: { amount: null, amount_status: 'unavailable' },
    accommodation_remaining: { amount: null, amount_status: 'unavailable' },
    other_remaining: { amount: null, amount_status: 'unavailable' },
    excluded_entry_count: 0,
    ...overrides,
  }
}

describe('evaluateSavedTripBudget (F10 / AT06)', () => {
  it('returns current 600 total and +900 difference, and keeps actual 125 ledger spend separate', () => {
    const trip = makeTrip()
    const snapshot = makeSnapshot(trip)
    const summary = makeSummary(trip, { total_expenses: 125 })

    const result = evaluateSavedTripBudget({
      trip,
      estimate: snapshot,
      estimateError: undefined,
      estimateLoading: false,
      includeLedgerSummary: true,
      summary,
      summaryError: undefined,
      summaryLoading: false,
    })

    expect(result.tripLimit).toBe(1500)
    expect(result.estimate).toMatchObject({
      state: 'current',
      estimateId: 3,
      currency: 'MYR',
      transportAmount: 240,
      accommodationAmount: 360,
      total: 600,
      difference: 900,
      overBudget: false,
      percentOfLimit: 40,
    })
    expect(result.ledger).toMatchObject({
      state: 'ready',
      currency: 'MYR',
      totalExpenses: 125,
    })
  })

  it('reports negative difference and overBudget when revised prices exceed the trip limit', () => {
    const trip = makeTrip()
    const snapshot = makeSnapshot(trip, {
      accommodation: {
        ...makeSnapshot(trip).accommodation,
        rooms: 2,
        price_per_night: 400,
        amount: 1600,
      },
      total: 1840,
      difference: -340,
      over_budget: true,
    })

    const view = evaluateSavedEstimate({
      trip,
      estimate: snapshot,
      error: undefined,
      isLoading: false,
    })
    expect(view).toMatchObject({
      state: 'current',
      total: 1840,
      difference: -340,
      overBudget: true,
      percentOfLimit: 123,
    })
  })

  it('keeps known component amounts without inventing a total or balance when a price is missing', () => {
    const trip = makeTrip()
    const base = makeSnapshot(trip)
    const partial = makeSnapshot(trip, {
      transport: {
        ...base.transport,
        amount: null,
        amount_status: 'unavailable',
        is_estimate: true,
        source: null,
        retrieved_at: null,
      },
      total: null,
      total_status: 'unavailable',
      difference: null,
      difference_status: 'unavailable',
      over_budget: null,
      over_budget_status: 'unavailable',
    })

    const view = evaluateSavedEstimate({
      trip,
      estimate: partial,
      error: undefined,
      isLoading: false,
    })
    expect(view).toEqual({
      state: 'partial',
      estimateId: 3,
      currency: 'MYR',
      transportMode: 'train',
      transportAmount: null,
      accommodationAmount: 360,
      nights: 2,
      rooms: 1,
      isEstimate: false,
      estimatedAt: '2026-12-18T01:00:00Z',
    })
  })

  it('treats explicit zero prices, same-day zero nights, and zero budget limit safely without dividing by zero', () => {
    const sameDayZeroLimitTrip = makeTrip({
      start_date: '2027-01-08',
      end_date: '2027-01-08',
      budget: 0,
    })
    const base = makeSnapshot(sameDayZeroLimitTrip)
    const zeroSnapshot = makeSnapshot(sameDayZeroLimitTrip, {
      transport: { ...base.transport, amount: 0 },
      accommodation: {
        ...base.accommodation,
        nights: 0,
        price_per_night: null,
        price_per_night_status: 'unavailable',
        amount: 0,
        source: 'trip_dates',
      },
      total: 0,
      difference: 0,
      over_budget: false,
    })

    const view = evaluateSavedEstimate({
      trip: sameDayZeroLimitTrip,
      estimate: zeroSnapshot,
      error: undefined,
      isLoading: false,
    })
    expect(view).toMatchObject({
      state: 'current',
      transportAmount: 0,
      accommodationAmount: 0,
      nights: 0,
      total: 0,
      difference: 0,
      overBudget: false,
      percentOfLimit: null,
    })
  })

  it('marks currency and destination changes as stale, keeping old currency and never relabelling', () => {
    const originalPenangMyr = makeTrip({ destination: 'Penang', currency: 'MYR' })
    const savedInMyr = makeSnapshot(originalPenangMyr)
    const changedToUsdIpoh = makeTrip({ destination: 'Ipoh', currency: 'USD' })

    const view = evaluateSavedEstimate({
      trip: changedToUsdIpoh,
      estimate: savedInMyr,
      error: undefined,
      isLoading: false,
    })
    expect(view).toEqual({
      state: 'stale',
      estimateId: 3,
      snapshotCurrency: 'MYR',
      snapshotTotal: 600,
      currencyChanged: true,
      changedFields: ['destination', 'currency'],
      estimatedAt: '2026-12-18T01:00:00Z',
    })
  })

  it('distinguishes 404 (none), 500/network (error), and mismatched trip_id responses', () => {
    const trip = makeTrip()
    const notFound = new ApiError('Budget estimate not found', 404, 'not_found')
    const serverFailure = new ApiError('Database unavailable', 500, 'server')
    const otherTripSnapshot = makeSnapshot(makeTrip({ id: 999 }))

    expect(
      evaluateSavedEstimate({ trip, estimate: undefined, error: notFound, isLoading: false }),
    ).toEqual({ state: 'none' })
    expect(
      evaluateSavedEstimate({ trip, estimate: undefined, error: serverFailure, isLoading: false }),
    ).toEqual({ state: 'error', message: 'Database unavailable' })
    expect(
      evaluateSavedEstimate({ trip, estimate: otherTripSnapshot, error: undefined, isLoading: false }),
    ).toEqual({ state: 'none' })
  })
})
