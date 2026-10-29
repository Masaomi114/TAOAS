// Owner: itinerary teammate. Replace and extend this page; do not change shared components, tokens or other modules.

import { Clock, Info, Lock, TriangleAlert } from 'lucide-react'
import { apiGet, type Conflict, type Itinerary, type ItineraryItem } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Badge, Card, ErrorState, LoadingState, SourceInfo, UnavailableValue } from '../../components'
import { formatDateTime, formatTime, formatWeekdayDate, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './ItineraryPage.module.css'

/** Readable names for the attraction types in the contract. */
const ATTRACTION_TYPE_LABELS: Record<ItineraryItem['attraction']['type'], string> = {
  cultural: 'Cultural',
  historical: 'Historical',
  natural: 'Nature',
  protected_area: 'Protected area',
  wildlife: 'Wildlife',
  market: 'Market',
  other: 'Other',
}

const PRIORITY_LABELS: Record<ItineraryItem['priority'], string> = {
  high: 'High priority',
  medium: 'Medium priority',
  low: 'Low priority',
}

/** Collect the IDs of all items that appear in at least one conflict. */
function itemIdsWithConflicts(conflicts: Conflict[]): Set<number> {
  return new Set(conflicts.flatMap((conflict) => conflict.item_ids))
}

/** /trips/:tripId/itinerary — a day-by-day timeline of the trip. */
export function ItineraryPage() {
  const trip = useCurrentTrip()
  const { data: itinerary, error, isLoading, reload } = useApi(`itinerary-${trip.id}`, () =>
    apiGet<Itinerary>(`/api/itinerary/${trip.id}`),
  )

  if (isLoading) {
    return <LoadingState label="Loading itinerary" rows={5} />
  }
  if (error || !itinerary) {
    return <ErrorState title="Could not load the itinerary" message={error?.message ?? ''} onRetry={reload} />
  }

  const conflictItemIds = itemIdsWithConflicts(itinerary.conflicts)

  return (
    <section className={styles.page} aria-labelledby="itinerary-heading">
      <div className={styles.heading}>
        <h2 id="itinerary-heading" className="text-title2">
          Itinerary
        </h2>
        <p className="text-footnote text-secondary tabular-nums">
          Version {itinerary.version} · Generated {formatDateTime(itinerary.generated_at)}
        </p>
      </div>

      {itinerary.conflicts.length > 0 && (
        <Card
          tone="warning"
          size="regular"
          title={
            <span className={styles.conflictTitle}>
              <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
              {pluralize(itinerary.conflicts.length, 'conflict')} to review
            </span>
          }
        >
          <ul className={styles.conflictList}>
            {itinerary.conflicts.map((conflict, index) => (
              <li key={index}>{conflict.message}</li>
            ))}
          </ul>
        </Card>
      )}

      <ol className={styles.days}>
        {itinerary.days.map((day, dayIndex) => (
          <li key={day.date} className={styles.day}>
            <h3 className={styles.dayTitle}>
              Day {dayIndex + 1}
              <span className={styles.dayDate}>{formatWeekdayDate(day.date)}</span>
            </h3>

            {day.items.length === 0 ? (
              <p className={styles.emptyDay}>Nothing planned for this day.</p>
            ) : (
              <ol className={styles.timeline}>
                {day.items.map((item) => (
                  <TimelineItem key={item.item_id} item={item} hasConflict={conflictItemIds.has(item.item_id)} />
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

/** One visit in the timeline: time on the left, details on the right. */
function TimelineItem({ item, hasConflict }: { item: ItineraryItem; hasConflict: boolean }) {
  const { attraction } = item
  return (
    <li className={styles.item}>
      <div className={styles.time}>
        <span className={styles.startTime}>{formatTime(item.start_time)}</span>
        <span className={styles.endTime}>{formatTime(item.end_time)}</span>
      </div>

      <div className={styles.marker} aria-hidden="true">
        <span className={item.priority === 'high' ? `${styles.dot} ${styles.dotHigh}` : styles.dot} />
      </div>

      <div className={styles.card}>
        {item.travel_time_status !== 'not_applicable' && (
          <div className={styles.travel}>
            <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Travel from previous:</span>
            <UnavailableValue
              value={item.travel_time_from_previous_min}
              status={item.travel_time_status}
              format={(minutes) => `${minutes} min`}
              reason="No travel time estimate"
            />
          </div>
        )}

        <div className={styles.cardHeader}>
          <h4 className={styles.name}>{attraction.name}</h4>
          <div className={styles.badges}>
            {hasConflict && (
              <Badge tone="warning" icon={TriangleAlert}>
                Conflict
              </Badge>
            )}
            <Badge tone={item.priority === 'high' ? 'accent' : 'neutral'}>{PRIORITY_LABELS[item.priority]}</Badge>
            {item.locked && (
              <Badge icon={Lock} title="The generator will not move this visit">
                Locked
              </Badge>
            )}
          </div>
        </div>

        <dl className={styles.facts}>
          <div>
            <dt>Type</dt>
            <dd>{ATTRACTION_TYPE_LABELS[attraction.type]}</dd>
          </div>
          <div>
            <dt>Opening hours</dt>
            <dd className="tabular-nums">
              <UnavailableValue
                value={attraction.opening_hours}
                status={attraction.opening_hours_status}
                format={(hours) => `${formatTime(hours.open_time)}–${formatTime(hours.close_time)}`}
              />
            </dd>
          </div>
          <div>
            <dt>Visit</dt>
            <dd className="tabular-nums">{attraction.visit_duration_min} min</dd>
          </div>
        </dl>

        {item.reminders.length > 0 && (
          <ul className={styles.reminders} aria-label="Reminders">
            {item.reminders.map((reminder) => (
              <li key={reminder}>
                <Info size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{reminder}</span>
              </li>
            ))}
          </ul>
        )}

        {item.travel_time_status === 'available' && item.travel_time_source && (
          <SourceInfo source={`Travel time: ${item.travel_time_source}`} />
        )}
      </div>
    </li>
  )
}
