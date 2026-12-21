import { Luggage, MapPin, Plus, Users } from 'lucide-react'
import { apiGet, type TripRead } from '../api/client'
import { useApi } from '../api/useApi'
import {
  ButtonLink,
  EmptyState,
  ErrorState,
  GroupedList,
  GroupedListRow,
  LargeTitleHeader,
  LoadingState,
} from '../components'
import { formatDateRange, formatMoney, pluralize } from '../lib/format'
import { newTripState } from './tripCreateOrigin'
import styles from './TripsListPage.module.css'

/** /trips — the current user's trips, with a button to create a new one. */
export function TripsListPage() {
  const { data: trips, error, isLoading, reload } = useApi('trips', () => apiGet<TripRead[]>('/api/trips'))

  const newTripButton = (
    <ButtonLink to="/trips/new" state={newTripState('trips')} variant="filled" icon={Plus}>
      New Trip
    </ButtonLink>
  )

  return (
    <div className={styles.page}>
      <LargeTitleHeader
        title="My Trips"
        subtitle={trips && trips.length > 0 ? pluralize(trips.length, 'trip') : undefined}
        actions={trips && trips.length > 0 ? newTripButton : undefined}
      />

      {isLoading && <LoadingState label="Loading trips" rows={4} />}

      {error && <ErrorState title="Could not load your trips" message={error.message} onRetry={reload} />}

      {trips && trips.length === 0 && (
        <EmptyState
          icon={Luggage}
          title="No trips yet"
          message="Create a trip to compare destinations, estimate the budget, plan each day and keep a journal."
          action={newTripButton}
        />
      )}

      {trips && trips.length > 0 && (
        <GroupedList>
          {trips.map((trip) => (
            <GroupedListRow
              key={trip.id}
              to={`/trips/${trip.id}`}
              leading={<MapPin size={16} strokeWidth={1.75} />}
              title={trip.destination}
              subtitle={
                <>
                  {/* Keep the date range on one line; wrap only between the parts. */}
                  <span className={styles.noWrap}>{formatDateRange(trip.start_date, trip.end_date)}</span>
                  {' · '}From {trip.origin}
                </>
              }
              value={
                <span className={styles.meta}>
                  <span className={styles.budgetLimit}>{formatMoney(trip.budget, trip.currency)}</span>
                  <span className={styles.travellers} title={pluralize(trip.travellers, 'traveller')}>
                    <Users size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span className="visually-hidden">{pluralize(trip.travellers, 'traveller')}</span>
                    <span aria-hidden="true">{trip.travellers}</span>
                  </span>
                </span>
              }
            />
          ))}
        </GroupedList>
      )}
    </div>
  )
}
