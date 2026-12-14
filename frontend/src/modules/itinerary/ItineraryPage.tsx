// Owner: itinerary teammate. Replace and extend this page; do not change shared components, tokens or other modules.

import { useState, type ReactNode } from 'react'
import { CalendarPlus, Clock, Info, Lock, MapPinPlus, SlidersHorizontal, TriangleAlert } from 'lucide-react'
import { ApiError, type Conflict, type Itinerary, type ItineraryItem } from '../../api/client'
import { useApi } from '../../api/useApi'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  EstimatedBadge,
  LoadingState,
  SourceInfo,
  UnavailableValue,
} from '../../components'
import { formatDateTime, formatTime, formatWeekdayDate, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import { AddVisitPanel } from './AddVisitPanel'
import { GeneratePanel } from './GeneratePanel'
import { ItemEditor, type ItemChanges } from './ItemEditor'
import { loadItinerary, removeItem, updateItem } from './itineraryApi'
import { ATTRACTION_TYPE_LABELS, CHANGE_KIND_LABELS, PRIORITY_LABELS, saveErrorMessage } from './labels'
import { UnscheduledList } from './UnscheduledList'
import { VersionHistory } from './VersionHistory'
import styles from './ItineraryPage.module.css'

/** Collect the IDs of all items that appear in at least one conflict. */
function itemIdsWithConflicts(conflicts: Conflict[]): Set<number> {
  return new Set(conflicts.flatMap((conflict) => conflict.item_ids))
}

/** /trips/:tripId/itinerary — plan, edit and review the day-by-day timeline of the trip. */
export function ItineraryPage() {
  const trip = useCurrentTrip()
  const current = useApi(`itinerary-${trip.id}`, () => loadItinerary(trip.id, null))
  // null: show the current version; a number: show that saved version read-only.
  const [viewedVersion, setViewedVersion] = useState<number | null>(null)
  const viewed = useApi(`itinerary-${trip.id}-version-${viewedVersion}`, () =>
    viewedVersion === null ? Promise.resolve(undefined) : loadItinerary(trip.id, viewedVersion),
  )
  // Which form is open above the timeline: at most one at a time.
  const [openPanel, setOpenPanel] = useState<'none' | 'plan' | 'add'>('none')
  const isPlannerOpen = openPanel === 'plan'
  const setIsPlannerOpen = (isOpen: boolean) => setOpenPanel(isOpen ? 'plan' : 'none')

  if (current.isLoading) {
    return <LoadingState label="Loading itinerary" rows={5} />
  }

  const hasNoItinerary = current.error?.kind === 'not_found' && current.error.message === 'Itinerary not found'
  if (hasNoItinerary) {
    return (
      <section className={styles.page} aria-labelledby="itinerary-heading">
        <h2 id="itinerary-heading" className="text-title2">
          Itinerary
        </h2>
        {isPlannerOpen ? (
          <GeneratePanel
            tripId={trip.id}
            current={undefined}
            onGenerated={() => {
              setIsPlannerOpen(false)
              current.reload()
            }}
            onCancel={() => setIsPlannerOpen(false)}
          />
        ) : (
          <EmptyState
            icon={CalendarPlus}
            title="No itinerary yet"
            message="Choose attractions and plan the days of this trip."
            action={
              <Button variant="primary" icon={CalendarPlus} onClick={() => setIsPlannerOpen(true)}>
                Plan itinerary
              </Button>
            }
          />
        )}
      </section>
    )
  }

  const itinerary = current.data
  if (current.error || !itinerary) {
    return (
      <ErrorState
        title="Could not load the itinerary"
        message={current.error?.message ?? ''}
        onRetry={current.reload}
      />
    )
  }

  const isHistory = viewedVersion !== null
  const shown: Itinerary | undefined = isHistory ? viewed.data : itinerary
  const dates = itinerary.days.map((day) => day.date)

  /** Save one item change as a new version; the editor shows any error. */
  async function saveItem(item: ItineraryItem, changes: ItemChanges) {
    try {
      await updateItem(trip.id, item.item_id, {
        day: changes.day ?? null,
        start_time: changes.start_time ?? null,
        locked: changes.locked ?? null,
        expected_version: itinerary.version,
      })
      current.reload()
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        current.reload()
      }
      throw new Error(saveErrorMessage(failure), { cause: failure })
    }
  }

  /** Remove one visit as a new version; the editor shows any error. */
  async function deleteItem(item: ItineraryItem) {
    try {
      await removeItem(trip.id, item.item_id, itinerary.version)
      current.reload()
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        current.reload()
      }
      throw new Error(saveErrorMessage(failure), { cause: failure })
    }
  }

  const canEdit = !isHistory && !itinerary.is_stale

  return (
    <section className={styles.page} aria-labelledby="itinerary-heading">
      <div className={styles.heading}>
        <h2 id="itinerary-heading" className="text-title2">
          Itinerary
        </h2>
        <p className="text-footnote text-secondary tabular-nums">
          Version {itinerary.version} · {CHANGE_KIND_LABELS[itinerary.change_kind]} ·{' '}
          {formatDateTime(itinerary.generated_at)}
        </p>
      </div>

      {itinerary.is_stale && !isHistory && (
        <Card tone="warning" size="regular" title="The trip changed after this itinerary was made">
          <p>Plan the itinerary again to use the new trip details. Locked visits are kept.</p>
        </Card>
      )}

      {!isHistory && openPanel === 'plan' && (
        <GeneratePanel
          tripId={trip.id}
          current={itinerary}
          onGenerated={() => {
            setOpenPanel('none')
            current.reload()
          }}
          onCancel={() => setOpenPanel('none')}
          onFailed={current.reload}
        />
      )}
      {canEdit && openPanel === 'add' && (
        <AddVisitPanel
          tripId={trip.id}
          current={itinerary}
          onAdded={() => {
            setOpenPanel('none')
            current.reload()
          }}
          onCancel={() => setOpenPanel('none')}
          onFailed={current.reload}
        />
      )}
      {!isHistory && openPanel === 'none' && (
        <div className={styles.actions}>
          <Button icon={SlidersHorizontal} onClick={() => setOpenPanel('plan')}>
            Plan again
          </Button>
          {canEdit && (
            <Button icon={MapPinPlus} onClick={() => setOpenPanel('add')}>
              Add a place
            </Button>
          )}
        </div>
      )}

      <VersionHistory
        tripId={trip.id}
        currentVersion={itinerary.version}
        selectedVersion={viewedVersion}
        onSelect={setViewedVersion}
      />

      {isHistory && (
        <Card
          size="regular"
          title={`Viewing version ${viewedVersion} (read-only)`}
          accessory={
            <Button size="small" variant="plain" onClick={() => setViewedVersion(null)}>
              Back to current
            </Button>
          }
        >
          <p className="text-footnote text-secondary">Older versions are kept exactly as they were saved.</p>
        </Card>
      )}

      {isHistory && viewed.isLoading && <LoadingState label="Loading version" rows={3} />}
      {isHistory && viewed.error && (
        <ErrorState title="Could not load this version" message={viewed.error.message} onRetry={viewed.reload} />
      )}
      {shown && (
        <Timeline
          itinerary={shown}
          dates={dates}
          // Editing is only possible on the current, up-to-date version.
          onSaveItem={canEdit ? saveItem : undefined}
          onRemoveItem={canEdit ? deleteItem : undefined}
        />
      )}
    </section>
  )
}

interface TimelineProps {
  itinerary: Itinerary
  dates: string[]
  /** Undefined makes the timeline read-only. */
  onSaveItem?: (item: ItineraryItem, changes: ItemChanges) => Promise<void>
  onRemoveItem?: (item: ItineraryItem) => Promise<void>
}

/** Conflicts and the day-by-day list of visits of one version. */
function Timeline({ itinerary, dates, onSaveItem, onRemoveItem }: TimelineProps) {
  const conflictItemIds = itemIdsWithConflicts(itinerary.conflicts)
  return (
    <>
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

      <UnscheduledList entries={itinerary.unscheduled} />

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
                  <TimelineItem
                    key={item.item_id}
                    item={item}
                    hasConflict={conflictItemIds.has(item.item_id)}
                    editor={
                      onSaveItem && (
                        <ItemEditor
                          item={item}
                          day={day.date}
                          dates={dates}
                          onSave={(changes) => onSaveItem(item, changes)}
                          onRemove={onRemoveItem && (() => onRemoveItem(item))}
                        />
                      )
                    }
                  />
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </>
  )
}

interface TimelineItemProps {
  item: ItineraryItem
  hasConflict: boolean
  /** Edit controls, or undefined when the version is read-only. */
  editor?: ReactNode
}

/** The reminders with their sources; older versions without sources show the plain texts. */
function reminderNotes(item: ItineraryItem): { text: string; source: string | null }[] {
  if (item.reminder_notes.length > 0) return item.reminder_notes
  return item.reminders.map((text) => ({ text, source: null }))
}

/** M3's own kind-of-place guidance needs no source line; facts from data do. */
function isOwnGuidance(source: string): boolean {
  return source.startsWith('M3 ')
}

/** One visit in the timeline: time on the left, details on the right. */
function TimelineItem({ item, hasConflict, editor }: TimelineItemProps) {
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
            <dd className="tabular-nums">
              {attraction.visit_duration_min} min{' '}
              <EstimatedBadge
                isEstimate={attraction.visit_duration_estimate.is_estimate}
                source={attraction.visit_duration_estimate.source}
              />
            </dd>
          </div>
        </dl>

        {item.reminders.length > 0 && (
          <ul className={styles.reminders} aria-label="Reminders">
            {reminderNotes(item).map((note) => (
              <li key={note.text}>
                <Info size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {note.text}
                  {note.source && !isOwnGuidance(note.source) && (
                    <span className={styles.reminderSource}> Source: {note.source}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        {item.travel_time_status === 'available' && item.travel_time_estimate && (
          <div className={styles.badges}>
            <EstimatedBadge isEstimate={item.travel_time_estimate.is_estimate} source={item.travel_time_source} />
            <SourceInfo
              source={`Travel time: ${item.travel_time_estimate.source}`}
              retrievedAt={item.travel_time_estimate.retrieved_at}
            />
          </div>
        )}
        <SourceInfo source={attraction.source} retrievedAt={attraction.retrieved_at} />
        {editor}
      </div>
    </li>
  )
}
