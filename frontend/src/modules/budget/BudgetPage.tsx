// Owner: budget teammate. Replace and extend this page; do not change shared components, tokens or other modules.

import { BedDouble, Car, TrendingDown, TrendingUp } from 'lucide-react'
import { apiGet, type BudgetEstimate } from '../../api/client'
import { useApi } from '../../api/useApi'
import {
  Card,
  ErrorState,
  EstimatedBadge,
  GroupedList,
  GroupedListRow,
  LoadingState,
  Money,
  SourceInfo,
  UnavailableValue,
} from '../../components'
import { formatDateTime, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './BudgetPage.module.css'

/** /trips/:tripId/budget — estimated costs compared with the trip budget. */
export function BudgetPage() {
  const trip = useCurrentTrip()
  const { data: estimate, error, isLoading, reload } = useApi(`budget-${trip.id}`, () =>
    apiGet<BudgetEstimate>(`/api/budget/${trip.id}`),
  )

  if (isLoading) {
    return <LoadingState label="Loading budget" rows={4} />
  }
  if (error || !estimate) {
    return <ErrorState title="Could not load the budget" message={error?.message ?? ''} onRetry={reload} />
  }

  const { transport, accommodation, currency } = estimate
  // How much of the budget the total uses, capped at 100% for the bar.
  const usedShare = estimate.budget > 0 ? Math.min(estimate.total / estimate.budget, 1) : 1

  return (
    <section className={styles.page} aria-labelledby="budget-heading">
      <div className={styles.heading}>
        <h2 id="budget-heading" className="text-title2">
          Budget
        </h2>
        <p className="text-footnote text-secondary tabular-nums">
          Estimated {formatDateTime(estimate.estimated_at)}
        </p>
      </div>

      <Card>
        <div className={styles.totalRow}>
          <div>
            <p className={styles.totalLabel}>Estimated total</p>
            <p className={styles.totalAmount}>
              <Money amount={estimate.total} currency={currency} />
            </p>
          </div>
          <p className={styles.budgetOf}>
            of <Money amount={estimate.budget} currency={currency} />
          </p>
        </div>

        <div
          className={styles.meter}
          role="img"
          aria-label={`The estimate uses ${Math.round((estimate.total / Math.max(estimate.budget, 1)) * 100)}% of the budget`}
        >
          <span
            className={estimate.over_budget ? `${styles.meterFill} ${styles.meterOver}` : styles.meterFill}
            style={{ width: `${usedShare * 100}%` }}
          />
        </div>

        {estimate.over_budget ? (
          <p className={`${styles.verdict} ${styles.over}`}>
            <TrendingUp size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>
              Over budget by <Money amount={Math.abs(estimate.difference)} currency={currency} />
            </span>
          </p>
        ) : (
          <p className={`${styles.verdict} ${styles.under}`}>
            <TrendingDown size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>
              Under budget by <Money amount={estimate.difference} currency={currency} />
            </span>
          </p>
        )}
      </Card>

      <GroupedList header="Cost breakdown">
        <GroupedListRow
          leading={<Car size={16} strokeWidth={1.75} />}
          title={
            <span className={styles.lineTitle}>
              Transport <EstimatedBadge isEstimate={transport.is_estimate} source={transport.source} />
            </span>
          }
          subtitle={transport.details}
          value={<Money amount={transport.amount} currency={currency} />}
        >
          <SourceInfo source={transport.source} retrievedAt={estimate.estimated_at} />
        </GroupedListRow>
        <GroupedListRow
          leading={<BedDouble size={16} strokeWidth={1.75} />}
          title={
            <span className={styles.lineTitle}>
              Accommodation <EstimatedBadge isEstimate={accommodation.is_estimate} source={accommodation.source} />
            </span>
          }
          subtitle={
            <>
              {pluralize(accommodation.nights, 'night')} · Area:{' '}
              <UnavailableValue
                value={accommodation.location}
                status={accommodation.location_status}
                format={(location) => location.name}
                reason="No hotel data yet"
              />
            </>
          }
          value={<Money amount={accommodation.amount} currency={currency} />}
        >
          <SourceInfo source={accommodation.source} retrievedAt={estimate.estimated_at} />
        </GroupedListRow>
      </GroupedList>

      <GroupedList header="Summary">
        <GroupedListRow title="Total" value={<Money amount={estimate.total} currency={currency} />} />
        <GroupedListRow title="Budget" value={<Money amount={estimate.budget} currency={currency} />} />
        <GroupedListRow
          title="Difference"
          value={<Money amount={estimate.difference} currency={currency} showPlusSign />}
        />
      </GroupedList>
    </section>
  )
}
