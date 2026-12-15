import { useState } from 'react'
import { BedDouble, Car, TrendingDown, TrendingUp } from 'lucide-react'
import { apiGet, apiPost } from '../../api/client'
import type { TripRead } from '../../api/client'
import type { components } from '../../api/target-schema'
import { useApi } from '../../api/useApi'
import {
  Button,
  Card,
  ErrorState,
  EstimatedBadge,
  GroupedList,
  GroupedListRow,
  LoadingState,
  Money,
  NumberField,
  SourceInfo,
  UnavailableValue,
} from '../../components'
import { formatDateTime, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './BudgetPage.module.css'
import { BudgetLedgerPanel } from './BudgetLedgerPanel'
import { BudgetRecommendations } from './BudgetRecommendations'
import { TripSetupPanel } from './TripSetupPanel'

type Estimate = components['schemas']['BudgetEstimateSnapshot']
type EstimateInput = components['schemas']['EstimateSnapshotRequest']

/** /trips/:tripId/budget — saved, provenance-aware transportation and lodging costs. */
export function BudgetPage() {
  const trip = useCurrentTrip()
  const [tripDetailsById, setTripDetailsById] = useState<Record<number, TripRead>>({})
  const tripDetails = tripDetailsById[trip.id] ?? trip
  const { data: estimate, error, isLoading, reload } = useApi(`budget-v1-${trip.id}`, () =>
    apiGet<Estimate>(`/api/budget/v1/${trip.id}`),
  )
  const [transportMode, setTransportMode] = useState<'flight' | 'train'>('flight')
  const [transportPrice, setTransportPrice] = useState('')
  const [nightlyPrice, setNightlyPrice] = useState('')
  const [rooms, setRooms] = useState('1')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedEstimate, setSavedEstimate] = useState<Estimate | undefined>()
  const [recommendationRun, setRecommendationRun] = useState(0)
  const [pageView, setPageView] = useState<'recommendations' | 'ledger'>('recommendations')

  const visibleEstimate = savedEstimate ?? estimate

  async function generateEstimate() {
    setIsSaving(true)
    setSaveError('')
    const body: EstimateInput = {
      trip_id: trip.id,
      transport_mode: transportMode,
      transport_price: transportPrice === '' ? null : Number(transportPrice),
      accommodation_price_per_night: nightlyPrice === '' ? null : Number(nightlyPrice),
      rooms: Number(rooms),
    }
    try {
      const result = await apiPost<Estimate, EstimateInput>('/api/budget/v1/estimate', body)
      setSavedEstimate(result)
      setRecommendationRun((run) => run + 1)
    } catch (caught) {
      setSaveError(caught instanceof Error ? caught.message : 'Could not save the estimate.')
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading && !error) {
    return <LoadingState label="Loading budget" rows={4} />
  }

  if (error && error.kind !== 'not_found' && error.kind !== 'validation') {
    return <ErrorState title="Could not load the budget" message={error.message} onRetry={reload} />
  }

  const transport = visibleEstimate?.transport
  const accommodation = visibleEstimate?.accommodation
  const totalIsAvailable = visibleEstimate?.total_status === 'available'
  const usedShare = totalIsAvailable && visibleEstimate.budget > 0
    ? Math.min((visibleEstimate.total ?? 0) / visibleEstimate.budget, 1)
    : 0

  return (
    <section className={styles.page} aria-labelledby="budget-heading">
      <div className={styles.heading}>
        <h2 id="budget-heading" className="text-title2">Travel budget</h2>
        {visibleEstimate && <p className="text-footnote text-secondary tabular-nums">Saved {formatDateTime(visibleEstimate.estimated_at)} · Estimate dates {visibleEstimate.input_snapshot.trip.start_date} – {visibleEstimate.input_snapshot.trip.end_date}</p>}
      </div>

      <div role="tablist" aria-label="My Trip pages" className={styles.formAction}>
        <Button id="recommendations-tab" role="tab" aria-controls="recommendations-panel" aria-selected={pageView === 'recommendations'} variant={pageView === 'recommendations' ? 'primary' : 'secondary'} onClick={() => setPageView('recommendations')}>Recommendations</Button>
        <Button id="ledger-tab" role="tab" aria-controls="ledger-panel" aria-selected={pageView === 'ledger'} variant={pageView === 'ledger' ? 'primary' : 'secondary'} onClick={() => setPageView('ledger')}>Expense Ledger</Button>
      </div>

      <div id="recommendations-panel" role="tabpanel" aria-labelledby="recommendations-tab" hidden={pageView !== 'recommendations'}>
      <TripSetupPanel
        key={`${tripDetails.id}-${tripDetails.updated_at}`}
        trip={tripDetails}
        onSaved={(updatedTrip) => {
          setTripDetailsById((current) => ({ ...current, [updatedTrip.id]: updatedTrip }))
          setRecommendationRun((run) => run + 1)
        }}
      />
      <Card>
        <div className={styles.formHeading}>
          <h3 className="text-headline">Generate a cost snapshot</h3>
          <p className="text-subheadline text-secondary">Enter known prices. Unavailable provider prices stay clearly marked as unknown.</p>
        </div>
        <div className={styles.formGrid}>
          <label className={styles.selectField}>
            <span>Transportation</span>
            <select value={transportMode} onChange={(event) => setTransportMode(event.target.value as 'flight' | 'train')}>
              <option value="flight">Flight</option>
              <option value="train">Train</option>
            </select>
          </label>
          <NumberField label="Return fare for everyone" value={transportPrice} onChange={setTransportPrice} allowDecimals min="0" placeholder="Enter if known" />
          <NumberField label="Accommodation per room, per night" value={nightlyPrice} onChange={setNightlyPrice} allowDecimals min="0" placeholder="Enter if known" />
          <NumberField label="Rooms" value={rooms} onChange={setRooms} min="1" />
        </div>
        <div className={styles.formAction}>
          <Button variant="primary" onClick={generateEstimate} loading={isSaving} disabled={!Number.isInteger(Number(rooms)) || Number(rooms) < 1}>
            Generate plan
          </Button>
          {saveError && <p className="text-footnote" role="alert">{saveError}</p>}
        </div>
      </Card>

      {!visibleEstimate ? (
        <Card><p className="text-subheadline text-secondary">{error?.kind === 'validation'
          ? 'Estimates require a destination supported by the trip timezone catalog. The expense ledger remains available.'
          : 'No estimate has been saved for this trip yet. Prices from flight, train, hotel, and homestay providers are not configured.'}</p></Card>
      ) : (
        <>
          <Card>
            <div className={styles.totalRow}>
              <div>
                <p className={styles.totalLabel}>Transportation and accommodation</p>
                <p className={styles.totalAmount}>
                  <UnavailableValue value={visibleEstimate.total} status={visibleEstimate.total_status} format={(value) => <Money amount={value} currency={visibleEstimate.currency} />} reason="A required price is unavailable" />
                </p>
              </div>
              <p className={styles.budgetOf}>of <Money amount={visibleEstimate.budget} currency={visibleEstimate.currency} /></p>
            </div>
            {totalIsAvailable && (
              <>
                <div className={styles.meter} role="img" aria-label={`The estimate uses ${Math.round(usedShare * 100)}% of the trip budget`}>
                  <span className={visibleEstimate.over_budget ? `${styles.meterFill} ${styles.meterOver}` : styles.meterFill} style={{ width: `${usedShare * 100}%` }} />
                </div>
                {visibleEstimate.over_budget ? (
                  <p className={`${styles.verdict} ${styles.over}`}><TrendingUp size={16} aria-hidden="true" />Over budget by <Money amount={Math.abs(visibleEstimate.difference ?? 0)} currency={visibleEstimate.currency} /></p>
                ) : (
                  <p className={`${styles.verdict} ${styles.under}`}><TrendingDown size={16} aria-hidden="true" />Within budget by <Money amount={visibleEstimate.difference ?? 0} currency={visibleEstimate.currency} /></p>
                )}
              </>
            )}
          </Card>

          <GroupedList header="Transportation">
            <GroupedListRow leading={<Car size={16} strokeWidth={1.75} />} title={<span className={styles.lineTitle}>{transport?.details}<EstimatedBadge isEstimate={transport?.is_estimate ?? false} source={transport?.source} /></span>} value={<UnavailableValue value={transport?.amount ?? null} status={transport?.amount_status ?? 'unavailable'} format={(amount) => <Money amount={amount} currency={visibleEstimate.currency} />} reason="No fare was entered or returned by a provider" />}>
              <SourceInfo source={transport?.source} retrievedAt={transport?.retrieved_at} />
            </GroupedListRow>
          </GroupedList>

          <GroupedList header="Accommodation">
            <GroupedListRow leading={<BedDouble size={16} strokeWidth={1.75} />} title={<span className={styles.lineTitle}>Hotel or homestay<EstimatedBadge isEstimate={accommodation?.is_estimate ?? false} source={accommodation?.source} /></span>} subtitle={<>{pluralize(accommodation?.nights ?? 0, 'night')} · Area: <UnavailableValue value={accommodation?.location ?? null} status={accommodation?.location_status ?? 'unavailable'} format={(location) => location.name} reason="No accommodation listing is available" /></>} value={<UnavailableValue value={accommodation?.amount ?? null} status={accommodation?.amount_status ?? 'unavailable'} format={(amount) => <Money amount={amount} currency={visibleEstimate.currency} />} reason="No nightly price was entered or returned by a provider" />}>
              <SourceInfo source={accommodation?.source} retrievedAt={accommodation?.retrieved_at} />
            </GroupedListRow>
          </GroupedList>

          <GroupedList header="Budget comparison">
            <GroupedListRow title="Trip budget" value={<Money amount={visibleEstimate.budget} currency={visibleEstimate.currency} />} />
            <GroupedListRow title="Difference" value={<UnavailableValue value={visibleEstimate.difference} status={visibleEstimate.difference_status} format={(amount) => <Money amount={amount} currency={visibleEstimate.currency} showPlusSign />} reason="Cannot compare the budget until both prices are available" />} />
          </GroupedList>
        </>
      )}
      <BudgetRecommendations generationKey={recommendationRun} tripInfo={tripDetails} />
      </div>
      <div id="ledger-panel" role="tabpanel" aria-labelledby="ledger-tab" hidden={pageView !== 'ledger'}>
        <BudgetLedgerPanel key={trip.id} onBudgetPlanSaved={() => setRecommendationRun((run) => run + 1)} />
      </div>
    </section>
  )
}
