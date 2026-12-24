import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { apiPost, type TripRead } from '../../api/client'
import type { components } from '../../api/target-schema'
import { Button, EstimatedBadge, Money, SourceInfo, UnavailableValue } from '../../components'
import { BudgetNumberField as NumberField } from './BudgetFields'
import { formatDateTime } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './BudgetPage.module.css'

type Transport = components['schemas']['TransportationRecommendationsRead']
type Stay = components['schemas']['AccommodationRecommendationsRead']
type TransportSort = 'price_asc' | 'price_desc' | 'departure_earliest' | 'departure_latest' | 'return_earliest' | 'return_latest'
type StaySort = 'price_asc' | 'price_desc' | 'rating_highest' | 'rating_lowest'
type Method = 'flight' | 'train'
interface Selection { id: string; category: 'travel' | 'accommodation'; label: string; amount: string; currency: string }

/** Independent searches with stale-response protection and explicit expense confirmation. */
export function BudgetRecommendations({ tripInfo, tripEditRevision = 0 }: { tripInfo?: TripRead; tripEditRevision?: number }) {
  const contextTrip = useCurrentTrip()
  const trip = tripInfo ?? contextTrip
  const [transport, setTransport] = useState<Transport>()
  const [stay, setStay] = useState<Stay>()
  const [transportBusy, setTransportBusy] = useState(false)
  const [stayBusy, setStayBusy] = useState(false)
  const [transportError, setTransportError] = useState('')
  const [stayError, setStayError] = useState('')
  const [transportSort, setTransportSort] = useState<TransportSort>('price_asc')
  const [staySort, setStaySort] = useState<StaySort>('price_asc')
  const [methods, setMethods] = useState<Method[]>(['flight', 'train'])
  const transportRequest = useRef(0)
  const stayRequest = useRef(0)
  const [selection, setSelection] = useState<Selection>()
  const [recordBusy, setRecordBusy] = useState(false)
  const [recordError, setRecordError] = useState('')
  const [recorded, setRecorded] = useState<string[]>([])

  async function searchTransport(sort = transportSort, selected = methods) {
    const request = ++transportRequest.current
    setTransportBusy(true); setTransportError(''); setTransport(undefined)
    try {
      const result = await apiPost<Transport, { trip_id: number; methods: Method[]; sort_by: TransportSort }>(
        '/api/budget/v1/recommendations/transport', { trip_id: trip.id, methods: selected, sort_by: sort })
      if (request === transportRequest.current) setTransport(result)
    } catch (error) {
      if (request === transportRequest.current) setTransportError(error instanceof Error ? error.message : 'Could not search fares.')
    } finally { if (request === transportRequest.current) setTransportBusy(false) }
  }

  async function searchStay(sort = staySort) {
    const request = ++stayRequest.current
    setStayBusy(true); setStayError(''); setStay(undefined)
    try {
      const result = await apiPost<Stay, { trip_id: number; sort_by: StaySort }>(
        '/api/budget/v1/recommendations/accommodation', { trip_id: trip.id, sort_by: sort })
      if (request === stayRequest.current) setStay(result)
    } catch (error) {
      if (request === stayRequest.current) setStayError(error instanceof Error ? error.message : 'Could not search stays.')
    } finally { if (request === stayRequest.current) setStayBusy(false) }
  }

  // The shared trip editor can change dates or budget independently of snapshots.
  // Refresh its recommendation data while keeping the section collapsed.
  const refreshTripRecommendations = useEffectEvent(() => {
    setSelection(undefined)
    void searchTransport()
    void searchStay()
  })
  useEffect(() => {
    let current = true
    if (tripEditRevision > 0) void Promise.resolve().then(() => { if (current) refreshTripRecommendations() })
    return () => { current = false }
  }, [tripEditRevision])
  useEffect(() => () => { transportRequest.current++; stayRequest.current++ }, [])

  function toggleMethod(method: Method) {
    const next = methods.includes(method) ? methods.filter((item) => item !== method) : [...methods, method]
    if (!next.length) return
    setMethods(next); void searchTransport(transportSort, next)
  }
  function select(id: string, category: Selection['category'], label: string, amount: number | null, currency: string) {
    if (currency !== trip.currency) return
    setSelection({ id, category, label, amount: amount === null ? '' : String(amount), currency })
    setRecordError('')
  }
  async function record() {
    if (!selection || recordBusy) return
    const amount = Number(selection.amount)
    if (!selection.amount || !Number.isFinite(amount) || amount < 0) { setRecordError('Enter the actual total to record.'); return }
    setRecordBusy(true); setRecordError('')
    const today = new Date()
    const date = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-')
    try {
      await apiPost(`/api/budget/v1/${trip.id}/expenses`, {
        kind: 'expense', category: selection.category, amount, expense_date: date,
        description: 'Selected recommendation: ' + selection.label, traveller_name: null, expected_currency: selection.currency,
      })
      setRecorded((current) => [...current, selection.id]); setSelection(undefined)
      window.dispatchEvent(new Event('budget-ledger-updated'))
    } catch (error) { setRecordError(error instanceof Error ? error.message : 'Could not record this expense.') }
    finally { setRecordBusy(false) }
  }

  return <section className={styles.recommendations} aria-label="Travel recommendations">
    <div className={styles.recommendationGrid}>
      <section className={styles.surface}>
        <h3 className="md-title-medium">Flights and trains</h3>
        <p className="md-body-medium">Round-trip options for everyone on the trip.</p>
        <fieldset className={styles.filters}><legend>Transportation methods</legend>
          {(['flight', 'train'] as const).map((method) => <label key={method}><input type="checkbox"
            checked={methods.includes(method)} disabled={methods.length === 1 && methods.includes(method)}
            onChange={() => toggleMethod(method)} />{method === 'flight' ? 'Flights' : 'Trains'}</label>)}
        </fieldset>
        <label className={styles.selectField}>Sort transportation<select aria-label="Sort transportation" value={transportSort}
          onChange={(event) => { const sort = event.target.value as TransportSort; setTransportSort(sort); void searchTransport(sort) }}>
          <option value="price_asc">Lowest price</option><option value="price_desc">Highest price</option>
          <option value="departure_earliest">Earliest departure</option><option value="departure_latest">Latest departure</option>
          <option value="return_earliest">Earliest return</option><option value="return_latest">Latest return</option>
        </select></label>
        <Button variant="tonal" loading={transportBusy} onClick={() => void searchTransport()}>Search fares</Button>
        {transportError && <p role="alert">{transportError} <Button variant="text" onClick={() => void searchTransport()}>Retry fares</Button></p>}
        {!transport && !transportBusy && !transportError && <p className="md-body-small">Search to check fare availability.</p>}
        {transport && <div aria-live="polite" className={styles.resultList}>
          {!transport.items.length && <p>{transport.status === 'unavailable' ? 'Unavailable' : 'No matching options'}: {transport.reason}</p>}
          {transport.items.map((item) => <article className={styles.result} key={item.option_id}>
            <h4 className="md-title-medium">{item.method} · {item.departure_location} → {item.arrival_location}</h4>
            <p>{item.departure_date} – {item.return_date}</p>
            {item.departure_time && <p>Departs {formatDateTime(item.departure_time)}</p>}
            {item.arrival_time && <p>Arrives {formatDateTime(item.arrival_time)}</p>}
            {item.return_departure_time && <p>Return departs {formatDateTime(item.return_departure_time)}</p>}
            {item.return_arrival_time && <p>Return arrives {formatDateTime(item.return_arrival_time)}</p>}
            {item.service_number && <p>{item.service_number}</p>}
            <p><UnavailableValue value={item.estimated_price} status={item.estimated_price_status} format={(amount) => <Money amount={amount} currency={item.currency} />} /> · Whole-party return</p>
            <TriangleAlert className={styles.cautionIcon} size={18} aria-hidden="true" /><EstimatedBadge isEstimate source={item.source} />
            <p>Budget: <UnavailableValue value={item.within_budget} status={item.within_budget_status} format={(value) => value ? 'Within budget' : 'Over budget'} /></p>
            {item.booking_url && <a href={item.booking_url} target="_blank" rel="noreferrer">Provider booking details</a>}
            <SourceInfo source={item.source} retrievedAt={item.retrieved_at} />
            {item.estimated_price !== null && item.currency === trip.currency && <Button variant="outlined" disabled={recorded.includes(item.option_id)}
              onClick={() => select(item.option_id, 'travel', item.method + ' ' + item.departure_location + ' to ' + item.arrival_location, item.estimated_price, item.currency)}>
              {recorded.includes(item.option_id) ? 'Recorded in ledger' : 'Select and record expense'}</Button>}
          </article>)}
          <SourceInfo source={transport.source} retrievedAt={transport.retrieved_at} />
        </div>}
      </section>
      <section className={styles.surface}>
        <h3 className="md-title-medium">Hotels and homestays</h3>
        <p className="md-body-medium">Listings for {trip.destination}; stay dates are not assigned.</p>
        <label className={styles.selectField}>Sort accommodation<select aria-label="Sort accommodation" value={staySort}
          onChange={(event) => { const sort = event.target.value as StaySort; setStaySort(sort); void searchStay(sort) }}>
          <option value="price_asc">Lowest price</option><option value="price_desc">Highest price</option>
          <option value="rating_highest">Highest rating</option><option value="rating_lowest">Lowest rating</option>
        </select></label>
        <Button variant="tonal" loading={stayBusy} onClick={() => void searchStay()}>Search stays</Button>
        {stayError && <p role="alert">{stayError} <Button variant="text" onClick={() => void searchStay()}>Retry stays</Button></p>}
        {!stay && !stayBusy && !stayError && <p className="md-body-small">Search to check accommodation availability.</p>}
        {stay && <div aria-live="polite" className={styles.resultList}>
          {!stay.items.length && <p>{stay.status === 'unavailable' ? 'Unavailable' : 'No matching options'}: {stay.reason}</p>}
          {stay.items.map((item) => <article className={styles.result} key={item.option_id}>
            <h4 className="md-title-medium">{item.name} · {item.kind}</h4>
            {item.location && <p>{item.location}</p>}
            <p><UnavailableValue value={item.estimated_price} status={item.estimated_price_status} format={(amount) => <Money amount={amount} currency={item.currency} />} /> · {item.price_basis?.replaceAll('_', ' ') ?? 'Price basis unavailable'}</p>
            <TriangleAlert className={styles.cautionIcon} size={18} aria-hidden="true" /><EstimatedBadge isEstimate source={item.source} />
            <p>Rating: <UnavailableValue value={item.rating} status={item.rating_status} format={(value) => value.toFixed(1)} /></p>
            <p>Budget: <UnavailableValue value={item.within_budget} status={item.within_budget_status} format={(value) => value ? 'Within budget' : 'Over budget'} /></p>
            {item.booking_url && <a href={item.booking_url} target="_blank" rel="noreferrer">Provider booking details</a>}
            <SourceInfo source={item.source} retrievedAt={item.retrieved_at} />
            {item.currency === trip.currency && <Button variant="outlined" disabled={recorded.includes(item.option_id)}
              onClick={() => select(item.option_id, 'accommodation', item.name, item.price_basis === 'per_stay' ? item.estimated_price : null, item.currency)}>
              {recorded.includes(item.option_id) ? 'Recorded in ledger' : 'Select and record expense'}</Button>}
          </article>)}
          <SourceInfo source={stay.source} retrievedAt={stay.retrieved_at} />
        </div>}
      </section>
    </div>
    {selection && <section className={styles.surface} aria-label="Confirm expense">
      <h4 className="md-title-medium">Confirm actual total</h4><p>{selection.label} · Confirm the full amount in {selection.currency} before recording.</p>
      <NumberField label="Actual total" value={selection.amount} onChange={(amount) => setSelection({ ...selection, amount })} allowDecimals min="0" />
      {recordError && <p role="alert">{recordError}</p>}
      <div className={styles.formAction}><Button variant="filled" loading={recordBusy} onClick={() => void record()}>Confirm expense</Button>
        <Button variant="text" onClick={() => setSelection(undefined)}>Cancel</Button></div>
    </section>}
    {recorded.length > 0 && <p role="status">Expense recorded in the ledger.</p>}
  </section>
}
