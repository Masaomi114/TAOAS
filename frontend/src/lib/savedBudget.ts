/**
 * Pure applicability and display rules for a trip's persisted v1 budget data
 * (task F10, section 3 rule 2 of the v5 plan).
 *
 * M3 (Itinerary) and M4 (Overview & Journal) consume saved budget snapshots
 * through these pure helpers. Never mix or sum:
 *   1. Trip limit (`trip.budget`)
 *   2. Transport & accommodation cost snapshot (`BudgetEstimateSnapshot`)
 *   3. Actual recorded ledger expenses (`BudgetSummary.total_expenses`)
 */

import type { ApiError, BudgetEstimateSnapshot, BudgetSummary, TripRead } from '../api/client'

export type ChangedTripField =
  | 'origin'
  | 'destination'
  | 'start_date'
  | 'end_date'
  | 'travellers'
  | 'budget'
  | 'currency'

export type SavedEstimateView =
  | { state: 'loading' }
  | { state: 'none' }
  | { state: 'error'; message: string }
  | {
      state: 'stale'
      estimateId: number
      /** Always the currency the old snapshot was calculated in — never relabelled. */
      snapshotCurrency: string
      snapshotTotal: number | null
      currencyChanged: boolean
      changedFields: ChangedTripField[]
      estimatedAt: string
    }
  | {
      state: 'partial'
      estimateId: number
      currency: string
      transportMode: BudgetEstimateSnapshot['input_snapshot']['transport_mode']
      transportAmount: number | null
      accommodationAmount: number | null
      nights: number
      rooms: number
      isEstimate: boolean
      estimatedAt: string
    }
  | {
      state: 'current'
      estimateId: number
      currency: string
      transportMode: BudgetEstimateSnapshot['input_snapshot']['transport_mode']
      transportAmount: number
      accommodationAmount: number
      nights: number
      rooms: number
      total: number
      /** `trip.budget - total`; negative means over budget. */
      difference: number
      overBudget: boolean
      /** Null when `trip.budget === 0` so zero limits never divide by zero. */
      percentOfLimit: number | null
      isEstimate: boolean
      estimatedAt: string
    }

export type SavedLedgerView =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | {
      state: 'ready'
      currency: string
      totalExpenses: number
      totalIncome: number
      travelExpenses: number
      accommodationExpenses: number
      otherExpenses: number
      excludedEntryCount: number
    }

export interface SavedTripBudgetEvaluation {
  tripId: number
  tripCurrency: string
  tripLimit: number
  estimate: SavedEstimateView
  ledger: SavedLedgerView
}

/** Compare the saved snapshot's frozen trip inputs against the current TripRead. */
export function findChangedTripFields(
  trip: TripRead,
  snapshotTrip: BudgetEstimateSnapshot['input_snapshot']['trip'],
): ChangedTripField[] {
  const changed: ChangedTripField[] = []
  if (snapshotTrip.origin !== trip.origin) changed.push('origin')
  if (snapshotTrip.destination !== trip.destination) changed.push('destination')
  if (snapshotTrip.start_date !== trip.start_date) changed.push('start_date')
  if (snapshotTrip.end_date !== trip.end_date) changed.push('end_date')
  if (snapshotTrip.travellers !== trip.travellers) changed.push('travellers')
  if (snapshotTrip.budget !== trip.budget) changed.push('budget')
  if (snapshotTrip.currency !== trip.currency) changed.push('currency')
  return changed
}

export interface EvaluateEstimateArgs {
  trip: TripRead
  estimate: BudgetEstimateSnapshot | undefined
  error: ApiError | undefined
  isLoading: boolean
}

/**
 * Evaluate `/api/budget/v1/{trip_id}` for the currently open trip.
 *
 * Order of checks (v5 section 3 rule 2):
 *   1. Loading / HTTP error (only 404 on an existing owned trip means `none`)
 *   2. Same-trip ownership (`estimate.trip_id === trip.id` and `input_snapshot.trip.id === trip.id`)
 *   3. Staleness across the 7 trip input fields (stale keeps old currency, never recalculates)
 *   4. Completeness (`total_status === 'unavailable'` -> `partial`, else `current`)
 */
export function evaluateSavedEstimate({
  trip,
  estimate,
  error,
  isLoading,
}: EvaluateEstimateArgs): SavedEstimateView {
  if (isLoading) {
    return { state: 'loading' }
  }
  if (error) {
    if (error.kind === 'not_found') {
      return { state: 'none' }
    }
    return { state: 'error', message: error.message }
  }
  if (!estimate || estimate.trip_id !== trip.id || estimate.input_snapshot.trip.id !== trip.id) {
    return { state: 'none' }
  }

  const changedFields = findChangedTripFields(trip, estimate.input_snapshot.trip)
  if (changedFields.length > 0 || estimate.currency !== trip.currency) {
    const allChanged: ChangedTripField[] =
      estimate.currency !== trip.currency && !changedFields.includes('currency')
        ? [...changedFields, 'currency']
        : changedFields
    return {
      state: 'stale',
      estimateId: estimate.estimate_id,
      snapshotCurrency: estimate.currency,
      snapshotTotal: estimate.total_status === 'available' ? estimate.total : null,
      currencyChanged: estimate.currency !== trip.currency,
      changedFields: allChanged,
      estimatedAt: estimate.estimated_at,
    }
  }

  if (
    estimate.total_status !== 'available' ||
    estimate.total === null ||
    estimate.difference === null ||
    estimate.over_budget === null
  ) {
    return {
      state: 'partial',
      estimateId: estimate.estimate_id,
      currency: estimate.currency,
      transportMode: estimate.input_snapshot.transport_mode,
      transportAmount:
        estimate.transport.amount_status === 'available' ? estimate.transport.amount : null,
      accommodationAmount:
        estimate.accommodation.amount_status === 'available' ? estimate.accommodation.amount : null,
      nights: estimate.accommodation.nights,
      rooms: estimate.accommodation.rooms,
      isEstimate: estimate.is_estimate,
      estimatedAt: estimate.estimated_at,
    }
  }

  const percentOfLimit =
    trip.budget > 0 ? Math.round((estimate.total / trip.budget) * 100) : null

  return {
    state: 'current',
    estimateId: estimate.estimate_id,
    currency: estimate.currency,
    transportMode: estimate.input_snapshot.transport_mode,
    transportAmount: estimate.transport.amount ?? 0,
    accommodationAmount: estimate.accommodation.amount ?? 0,
    nights: estimate.accommodation.nights,
    rooms: estimate.accommodation.rooms,
    total: estimate.total,
    difference: estimate.difference,
    overBudget: estimate.over_budget,
    percentOfLimit,
    isEstimate: estimate.is_estimate,
    estimatedAt: estimate.estimated_at,
  }
}

export interface EvaluateLedgerArgs {
  trip: TripRead
  enabled: boolean
  summary: BudgetSummary | undefined
  error: ApiError | undefined
  isLoading: boolean
}

/** Evaluate `/api/budget/v1/{trip_id}/summary` independently from cost estimates. */
export function evaluateSavedLedger({
  trip,
  enabled,
  summary,
  error,
  isLoading,
}: EvaluateLedgerArgs): SavedLedgerView {
  if (!enabled) {
    return { state: 'idle' }
  }
  if (isLoading) {
    return { state: 'loading' }
  }
  if (error) {
    return { state: 'error', message: error.message }
  }
  if (!summary || summary.trip_id !== trip.id || summary.currency !== trip.currency) {
    return { state: 'idle' }
  }
  return {
    state: 'ready',
    currency: summary.currency,
    totalExpenses: summary.total_expenses,
    totalIncome: summary.total_income,
    travelExpenses: summary.travel_expenses,
    accommodationExpenses: summary.accommodation_expenses,
    otherExpenses: summary.other_expenses,
    excludedEntryCount: summary.excluded_entry_count ?? 0,
  }
}

export function evaluateSavedTripBudget(args: {
  trip: TripRead
  estimate: BudgetEstimateSnapshot | undefined
  estimateError: ApiError | undefined
  estimateLoading: boolean
  includeLedgerSummary?: boolean
  summary?: BudgetSummary | undefined
  summaryError?: ApiError | undefined
  summaryLoading?: boolean
}): SavedTripBudgetEvaluation {
  return {
    tripId: args.trip.id,
    tripCurrency: args.trip.currency,
    tripLimit: args.trip.budget,
    estimate: evaluateSavedEstimate({
      trip: args.trip,
      estimate: args.estimate,
      error: args.estimateError,
      isLoading: args.estimateLoading,
    }),
    ledger: evaluateSavedLedger({
      trip: args.trip,
      enabled: Boolean(args.includeLedgerSummary),
      summary: args.summary,
      error: args.summaryError,
      isLoading: Boolean(args.summaryLoading),
    }),
  }
}
