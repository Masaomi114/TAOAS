import { BookOpen, Compass, Route, Wallet } from 'lucide-react'
import { Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { apiGet, type TripRead } from '../api/client'
import { useApi } from '../api/useApi'
import {
  ButtonLink,
  ErrorState,
  GroupedList,
  GroupedListRow,
  LargeTitleHeader,
  LoadingState,
  Money,
  SegmentedControl,
  type SegmentedOption,
} from '../components'
import { countTripDays, formatDateRange, pluralize } from '../lib/format'
import type { TripOutletContext } from './tripContext'
import styles from './TripDetailPage.module.css'

type ModuleTab = 'destination' | 'budget' | 'itinerary' | 'journal'

const MODULE_TABS: SegmentedOption<ModuleTab>[] = [
  { value: 'destination', label: 'Destination', icon: Compass },
  { value: 'budget', label: 'Budget', icon: Wallet },
  { value: 'itinerary', label: 'Itinerary', icon: Route },
  { value: 'journal', label: 'Journal', icon: BookOpen },
]

/** Find which module tab the current URL points at, e.g. /trips/3/budget → "budget". */
function currentTab(pathname: string): ModuleTab {
  const lastPart = pathname.split('/').filter(Boolean).pop()
  const match = MODULE_TABS.find((tab) => tab.value === lastPart)
  return match ? match.value : 'destination'
}

/**
 * /trips/:tripId — the trip summary, then a segmented control that switches
 * between the four module pages (nested routes, rendered in <Outlet />).
 */
export function TripDetailPage() {
  const { tripId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: trip, error, isLoading, reload } = useApi(`trip-${tripId}`, () =>
    apiGet<TripRead>(`/api/trips/${tripId}`),
  )

  if (isLoading) {
    return (
      <div className={styles.page}>
        <LargeTitleHeader title="Trip" back={{ to: '/trips', label: 'My Trips' }} />
        <LoadingState label="Loading trip" rows={4} />
      </div>
    )
  }

  if (error || !trip) {
    const isMissing = error?.kind === 'not_found'
    return (
      <div className={styles.page}>
        <LargeTitleHeader title="Trip" back={{ to: '/trips', label: 'My Trips' }} />
        {isMissing ? (
          <div className={styles.missing}>
            <ErrorState
              title="Trip not found"
              message="This trip does not exist or belongs to another account."
            />
            <ButtonLink to="/trips" variant="secondary">
              Back to My Trips
            </ButtonLink>
          </div>
        ) : (
          <ErrorState
            title="Could not load this trip"
            message={error?.message ?? 'Unknown error.'}
            onRetry={reload}
          />
        )}
      </div>
    )
  }

  const outletContext: TripOutletContext = { trip }
  const dayCount = countTripDays(trip.start_date, trip.end_date)

  return (
    <div className={styles.page}>
      <LargeTitleHeader
        title={trip.destination}
        subtitle={`From ${trip.origin} · ${formatDateRange(trip.start_date, trip.end_date)}`}
        back={{ to: '/trips', label: 'My Trips' }}
      />

      <div className={styles.summary}>
        <GroupedList header="Trip">
          <GroupedListRow title="From" value={trip.origin} />
          <GroupedListRow title="Dates" value={formatDateRange(trip.start_date, trip.end_date)} />
          <GroupedListRow title="Length" value={pluralize(dayCount, 'day')} />
          <GroupedListRow title="Travellers" value={trip.travellers} />
          <GroupedListRow title="Budget" value={<Money amount={trip.budget} currency={trip.currency} />} />
        </GroupedList>

        <GroupedList header="Preferences">
          <GroupedListRow
            title="Interests"
            subtitle={trip.interests.length > 0 ? trip.interests.join(', ') : 'None added'}
          />
          <GroupedListRow title="Request" subtitle={trip.request_text ?? 'None added'} />
        </GroupedList>
      </div>

      <div className={styles.modules}>
        <div className={styles.tabs}>
          <SegmentedControl
            ariaLabel="Trip sections"
            options={MODULE_TABS}
            value={currentTab(location.pathname)}
            onChange={(tab) => navigate(`/trips/${trip.id}/${tab}`)}
            fullWidth
          />
        </div>
        <Outlet context={outletContext} />
      </div>
    </div>
  )
}
