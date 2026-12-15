import { useEffect, useEffectEvent, useState } from 'react'
import { apiPost, type TripRead } from '../../api/client'
import type { components } from '../../api/target-schema'
import { Button, Card, EstimatedBadge, Money, SourceInfo, UnavailableValue } from '../../components'
import { formatDateTime } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'

type TransportResponse = components['schemas']['TransportationRecommendationsRead']
type StayResponse = components['schemas']['AccommodationRecommendationsRead']
type SortTransport = 'price_asc' | 'price_desc' | 'departure_earliest' | 'departure_latest' | 'return_earliest' | 'return_latest'
type SortStay = 'price_asc' | 'price_desc' | 'rating_highest' | 'rating_lowest'

/** Independent fare and stay searches. Missing provider data stays unavailable. */
export function BudgetRecommendations({ generationKey = 0, tripInfo }: { generationKey?: number; tripInfo?: TripRead }) {
  const contextTrip = useCurrentTrip()
  const trip = tripInfo ?? contextTrip
  const [transport, setTransport] = useState<TransportResponse>()
  const [stay, setStay] = useState<StayResponse>()
  const [transportBusy, setTransportBusy] = useState(false)
  const [stayBusy, setStayBusy] = useState(false)
  const [error, setError] = useState('')
  const [transportSort, setTransportSort] = useState<SortTransport>('price_asc')
  const [staySort, setStaySort] = useState<SortStay>('price_asc')
  const [transportMethods, setTransportMethods] = useState<Array<'flight' | 'train'>>(['flight', 'train'])
  const [recordingOption, setRecordingOption] = useState<string | null>(null)
  const [recordedOptions, setRecordedOptions] = useState<string[]>([])

  async function searchTransport(sortBy: SortTransport = transportSort) {
    setTransportBusy(true); setError('')
    try {
      setTransport(await apiPost<TransportResponse, { trip_id: number; methods: ('flight' | 'train')[]; sort_by: SortTransport }>('/api/budget/v1/recommendations/transport', { trip_id: trip.id, methods: transportMethods, sort_by: sortBy }))
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not search fares.') }
    finally { setTransportBusy(false) }
  }

  async function searchStay(sortBy: SortStay = staySort) {
    setStayBusy(true); setError('')
    try {
      setStay(await apiPost<StayResponse, { trip_id: number; sort_by: SortStay }>('/api/budget/v1/recommendations/accommodation', { trip_id: trip.id, sort_by: sortBy }))
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not search stays.') }
    finally { setStayBusy(false) }
  }

  const runGeneratedSearches = useEffectEvent(async () => {
    await Promise.all([searchTransport(), searchStay()])
  })

  useEffect(() => {
    if (generationKey < 1) return
    let active = true
    async function scheduleSearches() {
      await Promise.resolve()
      if (active) await runGeneratedSearches()
    }
    void scheduleSearches()
    return () => { active = false }
  }, [generationKey])

  async function recordSelection(optionId: string, category: 'travel' | 'accommodation', amount: number, label: string) {
    setRecordingOption(optionId); setError('')
    const today = new Date()
    const expenseDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    try {
      await apiPost<components['schemas']['BudgetExpenseRead'], components['schemas']['BudgetExpenseCreate']>(
        `/api/budget/v1/${trip.id}/expenses`,
        { kind: 'expense', category, amount, expense_date: expenseDate, description: `Selected recommendation: ${label}`, traveller_name: null },
      )
      setRecordedOptions((current) => [...current, optionId])
      window.dispatchEvent(new Event('budget-ledger-updated'))
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not record this selection.') }
    finally { setRecordingOption(null) }
  }

  function refreshTransportSort(value: SortTransport) {
    setTransportSort(value)
    void searchTransport(value)
  }

  function refreshStaySort(value: SortStay) {
    setStaySort(value)
    void searchStay(value)
  }

  return <section aria-label="Independent travel recommendations" style={{ display: 'grid', gap: 'var(--space-4)' }}>
    <h3 className="text-title3">Recommendations</h3>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 20rem), 1fr))', gap: 'var(--space-4)' }}>
      <Card>
        <h4 className="text-headline">Flights and trains</h4>
        <p className="text-subheadline text-secondary">Round-trip options for everyone on the trip.</p>
        <fieldset>
          <legend className="text-footnote">Search transportation methods</legend>
          {(['flight', 'train'] as const).map((method) => (
            <label key={method} style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', marginInlineEnd: 'var(--space-4)' }}>
              <input
                type="checkbox"
                checked={transportMethods.includes(method)}
                disabled={transportMethods.length === 1 && transportMethods.includes(method)}
                onChange={(event) => setTransportMethods((current) => event.target.checked
                  ? [...current, method]
                  : current.filter((item) => item !== method))}
              />
              {method === 'flight' ? 'Flights' : 'Trains'}
            </label>
          ))}
        </fieldset>
        <label className="text-footnote">Sort by <select aria-label="Sort transportation" value={transportSort} onChange={(event) => refreshTransportSort(event.target.value as SortTransport)}><option value="price_asc">Lowest price</option><option value="price_desc">Highest price</option><option value="departure_earliest">Earliest departure</option><option value="departure_latest">Latest departure</option><option value="return_earliest">Earliest return</option><option value="return_latest">Latest return</option></select></label>
        <Button variant="secondary" onClick={() => void searchTransport()} loading={transportBusy}>Search fares</Button>
        {transport && <div aria-live="polite">
          {transport.items.length === 0 ? <p className="text-subheadline text-secondary">{transport.status === 'unavailable' ? 'Unavailable' : 'No matching options'}: {transport.reason ?? 'No further details were provided.'}</p> : transport.items.map((item) => <article key={item.option_id}>
            <p>{item.method} · {item.departure_location} → {item.arrival_location}</p>
            <p>{item.departure_date} – {item.return_date}{item.departure_time && ` · Departs ${formatDateTime(item.departure_time)}`}{item.arrival_time && ` · Arrives ${formatDateTime(item.arrival_time)}`}{item.return_departure_time && ` · Return departs ${formatDateTime(item.return_departure_time)}`}{item.return_arrival_time && ` · Return arrives ${formatDateTime(item.return_arrival_time)}`}{item.service_number && ` · ${item.service_number}`}</p>
            <p><UnavailableValue value={item.estimated_price} status={item.estimated_price_status} format={(amount) => <Money amount={amount} currency={item.currency} />} /><EstimatedBadge isEstimate={item.is_estimate} source={item.source} /></p>
            <p>Budget: <UnavailableValue value={item.within_budget} status={item.within_budget_status} format={(within) => within ? 'Within budget' : 'Over budget'} /></p>
            {item.booking_url && <a href={item.booking_url} target="_blank" rel="noreferrer">Provider booking details</a>}
            {item.estimated_price !== null && <Button variant="secondary" loading={recordingOption === item.option_id} disabled={recordedOptions.includes(item.option_id)} onClick={() => void recordSelection(item.option_id, 'travel', item.estimated_price!, `${item.method} ${item.departure_location} to ${item.arrival_location} (${item.departure_date} to ${item.return_date})${item.service_number ? ` · ${item.service_number}` : ''}`)}>{recordedOptions.includes(item.option_id) ? 'Recorded in ledger' : 'Select and record expense'}</Button>}
            <SourceInfo source={item.source} retrievedAt={item.retrieved_at} />
          </article>)}
          <SourceInfo source={transport.source} retrievedAt={transport.retrieved_at} />
        </div>}
      </Card>
      <Card>
        <h4 className="text-headline">Hotels and homestays</h4>
        <p className="text-subheadline text-secondary">Listings for {trip.destination}; stay dates are not assigned.</p>
        <label className="text-footnote">Sort by <select aria-label="Sort accommodation" value={staySort} onChange={(event) => refreshStaySort(event.target.value as SortStay)}><option value="price_asc">Lowest price</option><option value="price_desc">Highest price</option><option value="rating_highest">Highest rating</option><option value="rating_lowest">Lowest rating</option></select></label>
        <Button variant="secondary" onClick={() => void searchStay()} loading={stayBusy}>Search stays</Button>
        {stay && <div aria-live="polite">
          {stay.items.length === 0 ? <p className="text-subheadline text-secondary">{stay.status === 'unavailable' ? 'Unavailable' : 'No matching options'}: {stay.reason ?? 'No further details were provided.'}</p> : stay.items.map((item) => <article key={item.option_id}>
            <p>{item.name} · {item.kind}</p>
            <p>{item.location && `${item.location} · `}<UnavailableValue value={item.estimated_price} status={item.estimated_price_status} format={(amount) => <Money amount={amount} currency={item.currency} />} />{item.price_basis && ` · ${item.price_basis.replaceAll('_', ' ')}`}<EstimatedBadge isEstimate={item.is_estimate} source={item.source} /></p>
            <p>Rating: <UnavailableValue value={item.rating} status={item.rating_status} format={(rating) => rating.toFixed(1)} /></p>
            <p>Budget: <UnavailableValue value={item.within_budget} status={item.within_budget_status} format={(within) => within ? 'Within budget' : 'Over budget'} /></p>
            {item.booking_url && <a href={item.booking_url} target="_blank" rel="noreferrer">Provider booking details</a>}
            {item.estimated_price !== null && <Button variant="secondary" loading={recordingOption === item.option_id} disabled={recordedOptions.includes(item.option_id)} onClick={() => void recordSelection(item.option_id, 'accommodation', item.estimated_price!, `${item.name} (${item.kind}${item.location ? ` · ${item.location}` : ''}; ${item.price_basis?.replaceAll('_', ' ') ?? 'estimated price'})`)}>{recordedOptions.includes(item.option_id) ? 'Recorded in ledger' : 'Select and record expense'}</Button>}
            <SourceInfo source={item.source} retrievedAt={item.retrieved_at} />
          </article>)}
          <SourceInfo source={stay.source} retrievedAt={stay.retrieved_at} />
        </div>}
      </Card>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>
}
