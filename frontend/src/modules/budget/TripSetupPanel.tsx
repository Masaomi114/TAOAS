import { useState } from 'react'
import { apiPatch, type TripRead, type TripUpdate } from '../../api/client'
import { Button, DestinationPicker, OutlinedTextField } from '../../components'
import { BudgetDateField as DateField, BudgetNumberField as NumberField } from './BudgetFields'
import { resolveDestination } from '../../lib/malaysiaDestinations'
import styles from './BudgetPage.module.css'
import { calculateReturnDate, inclusiveTripDays } from './tripDates'

/** Edit trip basics through the shared trips HTTP API, never through trip tables. */
export function TripSetupPanel({ trip, onSaved }: { trip: TripRead; onSaved: (trip: TripRead) => void }) {
  const [previousTrip, setPreviousTrip] = useState(trip)
  const [origin, setOrigin] = useState(trip.origin)
  const [destination, setDestination] = useState<string | null>(() => resolveDestination(trip.destination))
  const [choosingDestination, setChoosingDestination] = useState(false)
  const [startDate, setStartDate] = useState(trip.start_date)
  const [duration, setDuration] = useState(String(inclusiveTripDays(trip.start_date, trip.end_date)))
  const [isSaving, setIsSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  // Only replace drafts whose saved values changed. Duration depends on both dates.
  if (previousTrip !== trip) {
    setPreviousTrip(trip)
    if (previousTrip.origin !== trip.origin) setOrigin(trip.origin)
    if (previousTrip.destination !== trip.destination) {
      setDestination(resolveDestination(trip.destination))
      setChoosingDestination(false)
    }
    if (previousTrip.start_date !== trip.start_date || previousTrip.end_date !== trip.end_date) {
      setStartDate(trip.start_date)
      setDuration(String(inclusiveTripDays(trip.start_date, trip.end_date)))
    }
  }

  const returnDate = calculateReturnDate(startDate, Number(duration))

  async function saveTripDetails() {
    if (!origin.trim() || !destination || !startDate || !Number.isInteger(Number(duration)) || Number(duration) < 1 || !returnDate) {
      setError('Enter both locations, a departure date, and a duration of at least one day.')
      setMessage('')
      return
    }
    const update: TripUpdate = {
      origin: origin.trim(),
      destination,
      start_date: startDate,
      end_date: returnDate,
    }
    setIsSaving(true)
    setError('')
    setMessage('')
    try {
      const updated = await apiPatch<TripRead, TripUpdate>(`/api/trips/${trip.id}`, update)
      onSaved(updated)
      setMessage('Trip details saved. The return date was calculated from the duration.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save trip details.')
    } finally {
      setIsSaving(false)
    }
  }

  return <>
    <section className={styles.surface}>
      <div className={styles.formHeading}>
        <h3 className="md-title-medium">My Trip details</h3>
        <p className="md-body-medium">Edit the route and enter a departure date plus trip duration.</p>
      </div>
      {!resolveDestination(trip.destination) && (
        <p className={styles.notice} role="note">
          “{trip.destination}” is not in the Malaysian destination list. Choose a Malaysian destination below and save
          trip details to enable cost snapshots, destination analysis, and itinerary generation; category budget plans
          and the expense ledger remain available.
        </p>
      )}
      <div className={styles.formGrid}>
        <OutlinedTextField type="text" autoComplete="off" label="Origin" value={origin} onChange={setOrigin} />
        {choosingDestination || !destination ? <DestinationPicker value={destination}
          onSelect={(name) => { setDestination(name); setChoosingDestination(false) }}
          onClear={() => { setDestination(null); setChoosingDestination(true) }} /> :
          <div className={styles.inputField}>
            <span>Destination</span>
            <div className={styles.destinationValue}><strong>{destination}</strong>
              <Button variant="text" onClick={() => setChoosingDestination(true)}>Change destination</Button></div>
          </div>}
        <DateField label="Departure date" value={startDate} onChange={setStartDate} />
        <NumberField label="Trip duration (days)" value={duration} onChange={setDuration} min="1" />
      </div>
      <p className="md-body-small">Calculated return date: <output>{returnDate || '—'}</output></p>
      <p className="md-body-small">Travel goals: {trip.request_text || (trip.interests.length ? trip.interests.join(', ') : 'No goals were transferred yet.')}</p>
      <div className={styles.formAction}>
        <Button variant="outlined" onClick={saveTripDetails} loading={isSaving}>Save trip details</Button>
        {message && <p className="md-body-small" role="status">{message}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </div>
    </section>
  </>
}
