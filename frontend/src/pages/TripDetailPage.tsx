import { useEffect, useId, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  Compass,
  Route,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router'
import { apiGet, type TripRead } from '../api/client'
import { useApi } from '../api/useApi'
import { Button, ButtonLink, ErrorState, LargeTitleHeader, LoadingState, useWideLayout } from '../components'
import { TripForm } from './TripCreatePage'
import { useCurrentUser } from '../components/RequireAuth/currentUser'
import { countTripDays, formatDateRange, formatMoney, pluralize } from '../lib/format'
import { resolveDestination } from '../lib/malaysiaDestinations'
import { useTripBudgetState, type TripOutletContext } from './tripContext'
import styles from './TripDetailPage.module.css'

interface TripSection {
  /** The nested route, e.g. "budget" → /trips/7/budget. */
  path: string
  label: string
  continueLabel?: string
  description?: string
  icon: LucideIcon
}

/** The four parts of a trip, in planning order. There is no fifth. */
const TRIP_SECTIONS: TripSection[] = [
  { path: 'destination', label: 'Destination', icon: Compass },
  { path: 'budget', label: 'Budget', icon: Wallet },
  { path: 'itinerary', label: 'Itinerary', icon: Route },
  {
    path: 'journal',
    label: 'Journal',
    continueLabel: 'Overview & journal',
    description: 'Trip overview & journal',
    icon: BookOpen,
  },
]

/** The section after the open one, or null on the last (Journal). */
function nextSection(pathname: string): TripSection | null {
  const open = pathname.split('/').filter(Boolean).pop()
  const index = TRIP_SECTIONS.findIndex((section) => section.path === open)
  return index >= 0 && index < TRIP_SECTIONS.length - 1 ? TRIP_SECTIONS[index + 1] : null
}

/**
 * /trips/:tripId — loads the trip once, shows a one-line summary and a rail
 * with the four sections, and renders the open section in <Outlet />.
 *
 * Switching sections only changes the nested route, so this page (and the
 * loaded trip) stays mounted. Opening another trip id starts fresh.
 */
export function TripDetailPage() {
  const { tripId } = useParams()
  const user = useCurrentUser()
  useWideLayout()
  // The account is part of the key, so another account never sees this trip's data.
  const { data: trip, error, isLoading, reload } = useApi(`trip-${user?.id}-${tripId}`, () =>
    apiGet<TripRead>(`/api/trips/${tripId}`),
  )
  if (user === null) {
    // Only reachable without RequireAuth: never show a trip without its owner.
    throw new Error('TripDetailPage needs a signed-in account (RequireAuth).')
  }

  // While a different trip loads, show nothing from the previous one.
  if (isLoading || (trip && String(trip.id) !== tripId)) {
    return (
      <div className={styles.statePage}>
        <LargeTitleHeader title="Trip" back={{ to: '/trips', label: 'My trips' }} />
        <LoadingState label="Loading trip" rows={4} />
      </div>
    )
  }

  if (error || !trip) {
    const isMissing = error?.kind === 'not_found'
    return (
      <div className={styles.statePage}>
        <LargeTitleHeader title="Trip" back={{ to: '/trips', label: 'My trips' }} />
        {isMissing ? (
          <div className={styles.missing}>
            <ErrorState title="Trip not found" message="This trip does not exist or belongs to another account." />
            <ButtonLink to="/trips" variant="tonal">
              Back to My trips
            </ButtonLink>
          </div>
        ) : (
          <ErrorState title="Could not load this trip" message={error?.message ?? 'Unknown error.'} onRetry={reload} />
        )}
      </div>
    )
  }

  // key: another account or trip gets a fresh frame: closed details, empty
  // budget state and new section pages. Switching sections keeps this one.
  return <TripFrame key={`${user.id}:${trip.id}`} ownerId={user.id} trip={trip} />
}

/** The loaded trip: summary on top, section rail on the left, section page on the right. */
function TripFrame({ ownerId, trip: initialTrip }: { ownerId: number; trip: TripRead }) {
  const [trip, setTrip] = useState(initialTrip)
  function updateTrip(updated: TripRead) {
    setTrip((current) => updated.id === current.id && updated.user_id === ownerId && updated.updated_at >= current.updated_at
      ? updated : current)
  }
  // The latest budget calculation lives here, so it survives switching
  // sections and is dropped when the user leaves the trip.
  const budget = useTripBudgetState(ownerId, trip)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [focusDestinationOnEdit, setFocusDestinationOnEdit] = useState(false)
  const [lastEdit, setLastEdit] = useState<TripRead>()
  const detailsId = useId()
  const location = useLocation()
  const next = nextSection(location.pathname)
  const [editRevision, setEditRevision] = useState(0)
  const outletContext: TripOutletContext = { trip, budget, updateTrip, editRevision }
  const dayCount = countTripDays(trip.start_date, trip.end_date)
  const supportedDestination = resolveDestination(trip.destination) !== null

  // The browser tab names the trip, e.g. "Penang · TAOAS".
  useEffect(() => {
    document.title = `${trip.destination} · TAOAS`
  }, [trip.destination])

  return (
    <div className={styles.page}>
      <header className={styles.summary}>
        <h1 className={`md-headline-medium ${styles.title}`}>{trip.destination}</h1>
        <ul className={styles.facts} aria-label="Trip summary">
          <li className={styles.fact}>
            <Route size={20} strokeWidth={1.75} aria-hidden="true" />
            From {trip.origin}
          </li>
          <li className={styles.fact}>
            <CalendarDays size={20} strokeWidth={1.75} aria-hidden="true" />
            {formatDateRange(trip.start_date, trip.end_date)}
          </li>
          <li className={styles.fact}>
            <Users size={20} strokeWidth={1.75} aria-hidden="true" />
            {pluralize(trip.travellers, 'traveller')}
          </li>
          <li className={styles.fact}>
            <Wallet size={20} strokeWidth={1.75} aria-hidden="true" />
            {formatMoney(trip.budget, trip.currency)} limit
          </li>
        </ul>
        <button
          type="button"
          className={styles.detailsToggle}
          aria-expanded={detailsOpen}
          aria-controls={detailsId}
          onClick={() => setDetailsOpen((open) => !open)}
        >
          <ChevronDown
            size={20}
            strokeWidth={1.75}
            aria-hidden="true"
            className={detailsOpen ? styles.chevronOpen : undefined}
          />
          Trip details
        </button>
        <Button
          variant="tonal"
          onClick={() => {
            setFocusDestinationOnEdit(false)
            setEditing(true)
          }}
        >
          Edit trip
        </Button>
      </header>

      {!supportedDestination && (
        <div className={styles.unsupportedBanner} role="region" aria-label="Unsupported destination notice">
          <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" />
          <p className={styles.unsupportedText}>
            “{trip.destination}” is outside the Malaysian destination catalog. Destination analysis, cost snapshots,
            and itinerary generation require a listed Malaysian destination; category budget plans, expense ledger
            entries, and journal posts remain available.
          </p>
          <Button
            variant="tonal"
            onClick={() => {
              setFocusDestinationOnEdit(true)
              setEditing(true)
            }}
          >
            Choose Malaysian destination
          </Button>
        </div>
      )}

      {editing && (
        <TripForm
          mode="edit"
          trip={trip}
          focusDestination={focusDestinationOnEdit}
          onCancel={() => {
            setFocusDestinationOnEdit(false)
            setEditing(false)
          }}
          onSaved={(updated) => {
            updateTrip(updated)
            setLastEdit(updated)
            setEditRevision((revision) => revision + 1)
            setFocusDestinationOnEdit(false)
            setEditing(false)
          }}
        />
      )}
      {lastEdit === trip && !editing && <span role="status" className="md-body-medium">Trip updated.</span>}

      {detailsOpen && (
        <dl id={detailsId} className={styles.details}>
          <div>
            <dt>Length</dt>
            <dd>{pluralize(dayCount, 'day')}</dd>
          </div>
          <div>
            <dt>Interests</dt>
            <dd>{trip.interests.length > 0 ? trip.interests.join(', ') : 'None added'}</dd>
          </div>
          <div>
            <dt>Special requests</dt>
            <dd>{trip.request_text ?? 'None added'}</dd>
          </div>
        </dl>
      )}

      <div className={styles.body}>
        <nav className={styles.rail} aria-label="Trip sections">
          <ul>
            {TRIP_SECTIONS.map(({ path, label, description, icon: Icon }) => (
              <li key={path}>
                <NavLink
                  to={`/trips/${trip.id}/${path}`}
                  title={description}
                  className={({ isActive }) => `${styles.railItem} ${isActive ? styles.railItemActive : ''}`}
                >
                  <span className={styles.railIndicator}>
                    <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className={styles.railLabel}>{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.content}>
          {/* Reload analyses cached by trip id after an edit. Keep journal and budget drafts mounted. */}
          <Outlet context={outletContext} key={/\/(destination|itinerary)\/?$/.test(location.pathname)
            ? lastEdit?.updated_at : undefined} />
          {/* A hint, not a gate: any section can be opened from the rail at any time. */}
          {next && (
            <p className={styles.continue}>
              <Link to={`/trips/${trip.id}/${next.path}`} className={styles.continueLink}>
                Continue to {next.continueLabel ?? next.label}
                <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
