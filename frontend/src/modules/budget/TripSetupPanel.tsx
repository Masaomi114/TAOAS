import { useState } from 'react'
import { apiPatch, type TripRead, type TripUpdate } from '../../api/client'
import { Button, Card, DateField, NumberField, TextField } from '../../components'
import styles from './BudgetPage.module.css'
import { BudgetTripCreatePanel } from './BudgetTripCreatePanel'
import { calculateReturnDate, inclusiveTripDays } from './tripDates'

/** Edit trip basics through the shared trips HTTP API, never through trip tables. */
export function TripSetupPanel({ trip, onSaved }: { trip: TripRead; onSaved: (trip: TripRead) => void }) {
  const [origin, setOrigin] = useState(trip.origin)
  const [destination, setDestination] = useState(trip.destination)
  const [startDate, setStartDate] = useState(trip.start_date)
  const [duration, setDuration] = useState(String(inclusiveTripDays(trip.start_date, trip.end_date)))
  const [isSaving, setIsSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  const returnDate = calculateReturnDate(startDate, Number(duration))

  async function saveTripDetails() {
    if (!origin.trim() || !destination.trim() || !startDate || !Number.isInteger(Number(duration)) || Number(duration) < 1 || !returnDate) {
      setError('Enter both locations, a departure date, and a duration of at least one day.')
      setMessage('')
      return
    }
    const update: TripUpdate = {
      origin: origin.trim(),
      destination: destination.trim(),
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
    <Card>
      <div className={styles.formHeading}>
        <h3 className="text-headline">My Trip details</h3>
        <p className="text-subheadline text-secondary">Edit the route and enter a departure date plus trip duration. The return date is calculated automatically.</p>
      </div>
      <div className={styles.formGrid}>
        <TextField label="Origin" value={origin} onChange={setOrigin} />
        <TextField label="Destination" value={destination} onChange={setDestination} />
        <DateField label="Departure date" value={startDate} onChange={setStartDate} />
        <NumberField label="Trip duration (days)" value={duration} onChange={setDuration} min="1" />
      </div>
      <p className="text-footnote text-secondary">Calculated return date: <output>{returnDate || '—'}</output></p>
      <p className="text-footnote text-secondary">Travel goals from the shared trip record: {trip.request_text || (trip.interests.length ? trip.interests.join(', ') : 'No goals were transferred yet.')}</p>
      <div className={styles.formAction}>
        <Button variant="secondary" onClick={saveTripDetails} loading={isSaving}>Save trip details</Button>
        <Button variant="secondary" onClick={() => setCreateOpen((open) => !open)}>{createOpen ? 'Close create form' : 'Create My Trip'}</Button>
        {message && <p className="text-footnote" role="status">{message}</p>}
        {error && <p className="text-footnote" role="alert">{error}</p>}
      </div>
    </Card>
    {createOpen && <BudgetTripCreatePanel onClose={() => setCreateOpen(false)} />}
  </>
}
