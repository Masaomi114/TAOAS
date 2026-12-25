import { useEffect } from 'react'
import { apiGet, type BudgetEstimateSnapshot, type BudgetSummary, type TripRead } from '../api/client'
import { useApi } from '../api/useApi'
import { useCurrentUser } from '../components/RequireAuth/currentUser'
import { evaluateSavedTripBudget, type SavedTripBudgetEvaluation } from '../lib/savedBudget'

export interface UseSavedTripBudgetOptions {
  /** Also read `/api/budget/v1/{trip_id}/summary` for actual recorded expenses (used on M3 Itinerary and M4 Overview & Journal). */
  includeLedgerSummary?: boolean
}

export interface UseSavedTripBudgetResult extends SavedTripBudgetEvaluation {
  reloadEstimate: () => void
  reloadLedger: () => void
  reloadAll: () => void
}

/**
 * Read the persisted v1 budget snapshot (and optionally the ledger summary) on demand
 * for the open trip, keyed by account, trip ID, currency, and trip updated_at.
 *
 * Only consuming pages (M3 Itinerary and M4 Overview & Journal) call this hook;
 * TripFrame never preloads all four modules on mount.
 */
export function useSavedTripBudget(
  trip: TripRead,
  options: UseSavedTripBudgetOptions = {},
): UseSavedTripBudgetResult {
  const user = useCurrentUser()
  const ownerKey = user?.id ?? 'anon'
  const includeLedger = Boolean(options.includeLedgerSummary)
  const scopeKey = `${ownerKey}:${trip.id}:${trip.currency}:${trip.updated_at}`

  const estimateQuery = useApi(`saved-budget-estimate:${scopeKey}`, () =>
    apiGet<BudgetEstimateSnapshot>(`/api/budget/v1/${trip.id}`),
  )

  const summaryQuery = useApi(`saved-budget-summary:${scopeKey}:${includeLedger}`, () =>
    includeLedger
      ? apiGet<BudgetSummary>(`/api/budget/v1/${trip.id}/summary`)
      : Promise.resolve(undefined),
  )
  const reloadLedger = summaryQuery.reload

  useEffect(() => {
    if (!includeLedger) return
    window.addEventListener('budget-ledger-updated', reloadLedger)
    return () => window.removeEventListener('budget-ledger-updated', reloadLedger)
  }, [includeLedger, reloadLedger])

  const evaluated = evaluateSavedTripBudget({
    trip,
    estimate: estimateQuery.data,
    estimateError: estimateQuery.error,
    estimateLoading: estimateQuery.isLoading,
    includeLedgerSummary: includeLedger,
    summary: summaryQuery.data,
    summaryError: includeLedger ? summaryQuery.error : undefined,
    summaryLoading: includeLedger ? summaryQuery.isLoading : false,
  })

  return {
    ...evaluated,
    reloadEstimate: estimateQuery.reload,
    reloadLedger: summaryQuery.reload,
    reloadAll: () => {
      estimateQuery.reload()
      if (includeLedger) summaryQuery.reload()
    },
  }
}
