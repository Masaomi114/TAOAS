import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Car, BedDouble, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react'
import { ApiError, apiGet, apiPost, type TripRead } from '../../api/client'
import type { components } from '../../api/target-schema'
import { useApi } from '../../api/useApi'
import { Button, EstimatedBadge, LoadingState, Money, SourceInfo, UnavailableValue } from '../../components'
import { BudgetNumberField as NumberField } from './BudgetFields'
import { formatDateTime, pluralize } from '../../lib/format'
import { useCurrentTrip, useTripEditRevision, useUpdateCurrentTrip } from '../../pages/tripContext'
import styles from './BudgetPage.module.css'
import { BudgetLedgerPanel } from './BudgetLedgerPanel'
import { BudgetRecommendations } from './BudgetRecommendations'
import { TripSetupPanel } from './TripSetupPanel'

type Estimate = components['schemas']['BudgetEstimateSnapshot']
type EstimateInput = components['schemas']['EstimateSnapshotRequest']
type Tab = 'recommendations' | 'ledger'

function CostSnapshotForm({
  trip,
  estimate,
  onSaved,
  onReloadTrip,
  reloadingTrip,
  reloadError,
}: {
  trip: TripRead
  estimate: Estimate | undefined
  onSaved: (saved: Estimate) => void
  onReloadTrip: () => Promise<void>
  reloadingTrip: boolean
  reloadError: string
}) {
  const [formTripId] = useState(trip.id)
  const [formCurrency] = useState(trip.currency)
  const [modeDraft, setMode] = useState<'flight' | 'train'>()
  const [fareDraft, setFare] = useState<string>()
  const [nightlyDraft, setNightly] = useState<string>()
  const [roomsDraft, setRooms] = useState<string>()
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const mountedRef = useRef(true)
  const [saveError, setSaveError] = useState('')
  const [conflict, setConflict] = useState(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const tripEstimate = estimate?.trip_id === trip.id ? estimate : undefined
  const sameCurrencyEstimate = tripEstimate?.currency === formCurrency ? tripEstimate : undefined
  const crossCurrencyEstimate = tripEstimate && tripEstimate.currency !== formCurrency ? tripEstimate : undefined

  const mode = modeDraft ?? (tripEstimate?.input_snapshot.transport_mode === 'train' ? 'train' : 'flight')
  const fare = fareDraft ?? (sameCurrencyEstimate ? String(sameCurrencyEstimate.input_snapshot.transport_price ?? '') : '')
  const nightly = nightlyDraft ?? (sameCurrencyEstimate ? String(sameCurrencyEstimate.input_snapshot.accommodation_price_per_night ?? '') : '')
  const rooms = roomsDraft ?? String(tripEstimate?.input_snapshot.rooms ?? 1)

  const validPrices = [fare, nightly].every((value) => value === '' || (Number.isFinite(Number(value)) && Number(value) >= 0))
  const validRooms = Number.isInteger(Number(rooms)) && Number(rooms) >= 1

  async function generate() {
    if (savingRef.current || conflict) return
    if (trip.id !== formTripId || trip.currency !== formCurrency) {
      setConflict(true)
      setSaveError(`Trip currency changed to ${trip.currency}. Re-enter prices in ${trip.currency} before saving.`)
      return
    }
    savingRef.current = true
    setSaving(true)
    setSaveError('')
    const body: EstimateInput = {
      trip_id: formTripId,
      transport_mode: mode,
      transport_price: fare === '' ? null : Number(fare),
      accommodation_price_per_night: nightly === '' ? null : Number(nightly),
      rooms: Number(rooms),
      expected_currency: formCurrency,
    }
    try {
      const created = await apiPost<Estimate, EstimateInput>('/api/budget/v1/estimate', body)
      if (!mountedRef.current) return
      onSaved(created)
    } catch (error) {
      if (!mountedRef.current) return
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true)
        setSaveError(error.message)
      } else {
        setSaveError(error instanceof Error ? error.message : 'Could not save the estimate.')
      }
    } finally {
      if (mountedRef.current) {
        savingRef.current = false
        setSaving(false)
      }
    }
  }

  return <section className={styles.surface}>
    <h3 className="md-title-medium">Cost snapshot</h3>
    <p className="md-body-medium">Enter known prices in {trip.currency}. Blank means unknown. Zero is a valid price.</p>
    {crossCurrencyEstimate && <p className={styles.notice} role="status">
      Saved snapshot prices use {crossCurrencyEstimate.currency}. Enter amounts in {trip.currency} to generate a new plan.
    </p>}
    <div className={styles.formGrid}>
      <label className={styles.selectField}>Transportation<select value={mode} disabled={conflict} onChange={(event) => setMode(event.target.value as 'flight' | 'train')}>
        <option value="flight">Flight</option><option value="train">Train</option></select></label>
      <NumberField label="Return fare for everyone" value={fare} onChange={setFare} allowDecimals min="0" />
      <NumberField label="Accommodation per room, per night" value={nightly} onChange={setNightly} allowDecimals min="0" />
      <NumberField label="Rooms" value={rooms} onChange={setRooms} min="1" />
    </div>
    <div className={styles.formAction}>
      <Button variant="filled" onClick={() => void generate()} loading={saving} disabled={conflict || reloadingTrip || !validRooms || !validPrices}>Generate plan</Button>
      {conflict && <Button variant="outlined" loading={reloadingTrip} onClick={() => void onReloadTrip()}>Reload trip</Button>}
    </div>
    {saveError && <p className={styles.error} role="alert">{saveError}</p>}
    {conflict && <p className={styles.notice} role="status">Reloading will discard unsaved prices. If the currency changes, unsaved category budgets and ledger drafts will also be cleared.</p>}
    {reloadError && <p className={styles.error} role="alert">{reloadError}</p>}
  </section>
}

/** Trip budget, saved cost snapshots and the independent expense ledger. */
export function BudgetPage() {
  const trip = useCurrentTrip()
  const updateTrip = useUpdateCurrentTrip()
  const editRevision = useTripEditRevision()
  const query = useApi('budget-v1-' + trip.id, () => apiGet<Estimate>(`/api/budget/v1/${trip.id}`))
  const tripScope = `${trip.id}:${trip.currency}`
  const [saved, setSaved] = useState<Estimate>()
  const [generation, setGeneration] = useState(0)
  const [reloadVersion, setReloadVersion] = useState(0)
  const [reloadingScope, setReloadingScope] = useState<string>()
  const [reloadErrorState, setReloadErrorState] = useState<{ scope: string; message: string }>()
  const reloadingTrip = reloadingScope === tripScope
  const reloadError = reloadErrorState?.scope === tripScope ? reloadErrorState.message : ''
  const reloadRequestRef = useRef(0)
  const reloadingRef = useRef(false)
  const mountedRef = useRef(true)
  const [tab, setTab] = useState<Tab>('recommendations')
  const estimate = saved?.trip_id === trip.id ? saved : query.data
  const original = estimate?.input_snapshot.trip
  const stale = original && (original.origin !== trip.origin || original.destination !== trip.destination ||
    original.start_date !== trip.start_date || original.end_date !== trip.end_date ||
    original.travellers !== trip.travellers || original.budget !== trip.budget || original.currency !== trip.currency)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      reloadRequestRef.current += 1
      reloadingRef.current = false
    }
  }, [tripScope])

  async function reloadTripAfterConflict() {
    if (reloadingRef.current) return
    reloadingRef.current = true
    const requestId = ++reloadRequestRef.current
    const requestScope = tripScope
    setReloadingScope(requestScope)
    setReloadErrorState(undefined)
    try {
      const latestTrip = await apiGet<TripRead>(`/api/trips/${trip.id}`)
      if (!mountedRef.current || requestId !== reloadRequestRef.current) return
      updateTrip(latestTrip)
      setSaved(undefined)
      query.reload()
      window.dispatchEvent(new Event('budget-ledger-updated'))
      setReloadVersion((value) => value + 1)
    } catch (error) {
      if (!mountedRef.current || requestId !== reloadRequestRef.current) return
      setReloadErrorState({
        scope: requestScope,
        message: error instanceof Error ? error.message : 'Could not reload the trip.',
      })
    } finally {
      if (mountedRef.current && requestId === reloadRequestRef.current) {
        reloadingRef.current = false
        setReloadingScope(undefined)
      }
    }
  }

  function changeTab(next: Tab, focus = false) {
    setTab(next)
    if (focus) document.getElementById(next + '-tab')?.focus()
  }
  function onTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      changeTab(event.key === 'Home' ? 'recommendations' : event.key === 'End' ? 'ledger' :
        tab === 'recommendations' ? 'ledger' : 'recommendations', true)
    }
  }
  const total = estimate?.total ?? null
  const ratio = estimate && total !== null && estimate.budget > 0 ? total / estimate.budget * 100 : null

  return <section className={styles.page} aria-labelledby="budget-heading">
    <header className={styles.heading}>
      <h2 id="budget-heading" className="md-headline-small">Travel budget</h2>
      {estimate && <p className="md-body-small">Saved {formatDateTime(estimate.estimated_at)} · {estimate.currency} · {original?.start_date} – {original?.end_date}</p>}
      {stale && <p className={styles.notice} role="status">This snapshot uses earlier trip details. Generate a new snapshot to update it.</p>}
    </header>
    <div role="tablist" aria-label="Budget pages" className={styles.tabs}>
      {(['recommendations', 'ledger'] as const).map((key) => <button key={key} id={key + '-tab'} type="button" role="tab"
        aria-controls={key + '-panel'} aria-selected={tab === key} tabIndex={tab === key ? 0 : -1}
        onKeyDown={onTabKey} onClick={() => changeTab(key)}>{key === 'ledger' ? 'Expense Ledger' : 'Recommendations'}</button>)}
    </div>
    <div id="recommendations-panel" role="tabpanel" aria-labelledby="recommendations-tab" hidden={tab !== 'recommendations'} className={styles.panel}>
      <TripSetupPanel key={editRevision} trip={trip} onSaved={(updated) => { updateTrip(updated); setGeneration((value) => value + 1) }} />
      <CostSnapshotForm
        key={`${trip.id}:${trip.currency}:${reloadVersion}`}
        trip={trip}
        estimate={estimate}
        onSaved={(created) => {
          setSaved(created)
          setGeneration((value) => value + 1)
        }}
        onReloadTrip={reloadTripAfterConflict}
        reloadingTrip={reloadingTrip}
        reloadError={reloadError}
      />
      {query.isLoading && <LoadingState label="Loading budget" rows={3} />}
      {query.error && query.error.kind !== 'not_found' && <p role="alert">{query.error.message} <Button variant="text" onClick={query.reload}>Retry snapshot</Button></p>}
      {!estimate && !query.isLoading && (!query.error || query.error.kind === 'not_found') && <p>No saved estimate.</p>}
      {estimate && <section className={styles.surface}>
        <h3 className="md-title-medium">Transportation and accommodation total</h3>
        <div className={styles.totalAmount}><UnavailableValue value={total} status={estimate.total_status} format={(value) => <Money amount={value} currency={estimate.currency} />} /></div>
        <p className="md-body-medium">Original trip budget: <Money amount={estimate.budget} currency={estimate.currency} /></p>
        {total !== null && <>
          {ratio !== null && <><div className={styles.meter} role="img" aria-label={Math.round(ratio) + '% of budget used'}>
            <span className={estimate.over_budget ? styles.meterOver : styles.meterFill} style={{ width: Math.min(ratio, 100) + '%' }} />
          </div><p className="md-body-small">{Math.round(ratio)}% of budget used</p></>}
          {ratio === null && <p>Original budget is zero. Percentage unavailable.</p>}
          <p className={styles.verdict}>{estimate.over_budget ? <TrendingUp aria-hidden="true" /> : <TrendingDown aria-hidden="true" />}
            {estimate.over_budget ? 'Over budget by ' : 'Within budget by '}<Money amount={Math.abs(estimate.difference ?? 0)} currency={estimate.currency} /></p>
        </>}
        <div className={styles.detailRow}><Car aria-hidden="true" /><div><h4 className="md-title-medium">Transportation</h4>
          <UnavailableValue value={estimate.transport.amount} status={estimate.transport.amount_status} format={(amount) => <Money amount={amount} currency={estimate.currency} />} />
          {estimate.transport.is_estimate && <TriangleAlert className={styles.cautionIcon} size={18} aria-hidden="true" />}
          <EstimatedBadge isEstimate={estimate.transport.is_estimate} source={estimate.transport.source} />
          <SourceInfo source={estimate.transport.source} retrievedAt={estimate.transport.retrieved_at} /></div></div>
        <div className={styles.detailRow}><BedDouble aria-hidden="true" /><div><h4 className="md-title-medium">Hotel or homestay</h4>
          <p>{pluralize(estimate.accommodation.nights, 'night')} · {pluralize(estimate.accommodation.rooms, 'room')}</p>
          <UnavailableValue value={estimate.accommodation.amount} status={estimate.accommodation.amount_status} format={(amount) => <Money amount={amount} currency={estimate.currency} />} />
          {estimate.accommodation.is_estimate && <TriangleAlert className={styles.cautionIcon} size={18} aria-hidden="true" />}
          <EstimatedBadge isEstimate={estimate.accommodation.is_estimate} source={estimate.accommodation.source} />
          <SourceInfo source={estimate.accommodation.source} retrievedAt={estimate.accommodation.retrieved_at} /></div></div>
        <p>Difference: <UnavailableValue value={estimate.difference} status={estimate.difference_status} format={(amount) => <Money amount={amount} currency={estimate.currency} showPlusSign />} /></p>
      </section>}
      <BudgetRecommendations generationKey={generation + editRevision} tripInfo={trip} />
    </div>
    <div id="ledger-panel" role="tabpanel" aria-labelledby="ledger-tab" hidden={tab !== 'ledger'} className={styles.panel}>
      <BudgetLedgerPanel
        key={`${trip.id}:${trip.currency}`}
        onBudgetPlanSaved={() => setGeneration((value) => value + 1)}
      />
    </div>
  </section>
}
