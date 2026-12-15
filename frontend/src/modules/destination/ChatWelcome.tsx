import { Link } from 'react-router'
import { MessageCircle } from 'lucide-react'
import { apiGet, type TripRead } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, PenangIllustration } from '../../components'
import { formatDateRange } from '../../lib/format'
import styles from './ChatWelcome.module.css'

/** Examples the user can pick and then edit; picking one only fills the message box. */
const STARTER_QUESTIONS = [
  'Plan 3 days in Penang from Kuala Lumpur for 2 people next month',
  'Which Malaysian island is best for snorkelling in December?',
  'Where can we find good food and heritage walks on a long weekend?',
] as const

interface ChatWelcomeProps {
  /** Put a starter question into the message box (not sent). */
  onStarter: (text: string) => void
  /** "YYYY-MM-DD" for today, so tests can fix the date. */
  today?: string
}

function todayIso(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * What the assistant shows before the first message (design desk p. 1–3):
 * the Penang illustration, a greeting, three starter questions and the
 * user's own trips. Upcoming trips come first; if none is ahead, the list is
 * called "Recent trips" instead of pretending old trips are upcoming. Users
 * who never created a trip see the starter questions only. A failure to load
 * trips only affects this list, never the message box.
 */
export function ChatWelcome({ onStarter, today = todayIso() }: ChatWelcomeProps) {
  const { data, error, isLoading, reload } = useApi('assistant-trips', () => apiGet<TripRead[]>('/api/trips'))
  const trips = Array.isArray(data) ? data : []
  const upcoming = trips.filter((trip) => trip.end_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date))
  const recent = trips.filter((trip) => trip.end_date < today).sort((a, b) => b.start_date.localeCompare(a.start_date))
  const shown = (upcoming.length > 0 ? upcoming : recent).slice(0, 4)

  return (
    <div className={styles.welcome}>
      <div className={styles.hero}>
        <PenangIllustration className={styles.art} />
        <div className={styles.greeting}>
          <p className={styles.kicker}>Selamat datang</p>
          <h2 className="md-headline-medium">Where in Malaysia shall we go?</h2>
          <p className={styles.lead}>Ask anything, or plan by hand on the right.</p>
        </div>
      </div>

      <section aria-labelledby="starter-questions">
        <h3 id="starter-questions" className={styles.sectionTitle}>
          Try asking
        </h3>
        <ul className={styles.starters}>
          {STARTER_QUESTIONS.map((question) => (
            <li key={question}>
              <button type="button" className={styles.starter} onClick={() => onStarter(question)}>
                <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" />
                {question}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {error ? (
        <div className={styles.tripsError} role="alert">
          <span>Your trips could not be loaded. You can still ask the assistant.</span>
          <Button variant="text" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : (
        !isLoading &&
        shown.length > 0 && (
          <section aria-labelledby="your-trips">
            <h3 id="your-trips" className={styles.sectionTitle}>
              {upcoming.length > 0 ? 'Upcoming trips' : 'Recent trips'}
            </h3>
            <ul className={styles.trips}>
              {shown.map((trip) => (
                <li key={trip.id}>
                  <Link to={`/trips/${trip.id}`} className={styles.trip}>
                    <span className={styles.tripName}>{trip.destination}</span>
                    <span className={styles.tripDates}>{formatDateRange(trip.start_date, trip.end_date)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      )}
    </div>
  )
}
