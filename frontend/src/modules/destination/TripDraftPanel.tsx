import { useState } from 'react'
import { ArrowRight, CalendarDays, MapPin, Route, Users, Wallet } from 'lucide-react'
import { Button, DestinationPicker } from '../../components'
import { formatDateRange } from '../../lib/format'
import { resolveDestination } from '../../lib/malaysiaDestinations'
import { DraftSuggestions } from '../../pages/DraftSuggestions'
import { useTripDraft } from '../../pages/tripDraftContext'
import styles from './TripDraftPanel.module.css'

interface TripDraftPanelProps {
  /** "start": nothing asked yet, offer "Plan by hand". "draft": show what is known so far. */
  stage: 'start' | 'draft'
  /** Open /trips/new to check and create the trip. */
  onReview: () => void
}

/**
 * The right-hand column of the assistant (design trip p. 1–2, desk p. 1–4).
 *
 * Reads and writes the active trip draft only; it never sends anything. In
 * the "start" stage a destination picked here goes straight to the review
 * page. In the "draft" stage it lists origin, destination, dates, travellers,
 * budget limit and interests; a destination the assistant mentioned must be
 * confirmed against the Malaysian list before it counts. "Review trip
 * details" is always available: no goal check or analysis is required.
 */
export function TripDraftPanel({ stage, onReview }: TripDraftPanelProps) {
  const draft = useTripDraft()
  const [changing, setChanging] = useState(false)
  const values = draft.fields
  const selected = draft.selectedDestination
  const suggested = selected === null && values.destination !== '' ? resolveDestination(values.destination) : null

  if (stage === 'start') {
    return (
      <section className={styles.panel} aria-labelledby="plan-by-hand">
        <h2 id="plan-by-hand" className="md-title-large">
          Plan by hand
        </h2>
        <p className={styles.help}>Already know where to go? Pick a place and check the details. No chat needed.</p>
        <DestinationPicker
          value={selected}
          onSelect={(name) => {
            draft.selectDestination(name)
            onReview()
          }}
          label="Search a destination in Malaysia"
        />
      </section>
    )
  }

  const dates =
    values.start_date && values.end_date
      ? formatDateRange(values.start_date, values.end_date)
      : values.start_date || values.end_date || null

  return (
    <section className={styles.panel} aria-labelledby="trip-draft">
      <h2 id="trip-draft" className="md-title-large">
        Trip draft
      </h2>
      <p className={styles.help}>Filled from the chat. You can change anything before the trip is created.</p>

      <dl className={styles.rows}>
        <Row icon={Route} label="From" value={values.origin || null} />
        <div className={styles.row}>
          <MapPin size={20} strokeWidth={1.75} aria-hidden="true" />
          <dt>Destination</dt>
          <dd>
            {selected ?? (values.destination ? `${values.destination} (not confirmed)` : <Missing />)}
          </dd>
        </div>
        <Row icon={CalendarDays} label="Dates" value={dates} />
        <Row icon={Users} label="Travellers" value={values.travellers || null} />
        <Row
          icon={Wallet}
          label="Budget limit"
          value={values.budget === '' ? null : `${values.currency || 'MYR'} ${values.budget}`}
        />
        <Row icon={ArrowRight} label="Interests" value={values.interests || null} />
      </dl>

      <DraftSuggestions />

      {suggested && (
        <div className={styles.suggestion} role="note">
          <span>
            Use <strong>{suggested}</strong> as the destination?
          </span>
          <Button variant="tonal" onClick={() => draft.selectDestination(suggested)}>
            Use {suggested}
          </Button>
        </div>
      )}
      {selected === null && values.destination !== '' && !suggested && (
        <p className={styles.note} role="note">
          “{values.destination}” is not in the Malaysian destination list. Choose a destination to continue.
        </p>
      )}

      {changing ? (
        <DestinationPicker
          value={selected}
          onSelect={(name) => {
            draft.selectDestination(name)
            setChanging(false)
          }}
          onCancel={() => setChanging(false)}
          label="Search a destination in Malaysia"
          autoFocus
        />
      ) : (
        <Button variant="outlined" icon={MapPin} onClick={() => setChanging(true)}>
          {selected ? 'Change destination' : 'Choose destination'}
        </Button>
      )}

      <Button variant="filled" onClick={onReview}>
        Review trip details
      </Button>
    </section>
  )
}

function Missing() {
  return <span className={styles.missing}>Not yet</span>
}

function Row({ icon: Icon, label, value }: { icon: typeof Route; label: string; value: string | null }) {
  return (
    <div className={styles.row}>
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
      <dt>{label}</dt>
      <dd>{value ?? <Missing />}</dd>
    </div>
  )
}
