// Owner: itinerary teammate.

import { useState } from 'react'
import { CalendarPlus, LockOpen, Sparkles, TriangleAlert } from 'lucide-react'
import type {
  Attraction,
  CustomPlaceRead,
  GenerateItineraryRequest,
  Itinerary,
  ItineraryItem,
  ReplanItineraryRequest,
  TripRead,
} from '../../api/client'
import { Badge, Button, Card, ErrorState, LoadingState, SegmentedControl, type SegmentedOption } from '../../components'
import { useApi } from '../../api/useApi'
import { formatDateRange, formatTime, formatWeekdayDate, pluralize } from '../../lib/format'
import {
  DEFAULT_DAY_END,
  DEFAULT_DAY_START,
  DEFAULT_OVERFLOW,
  DEFAULT_TRAVEL_MODE,
  generateItinerary,
  loadAllAttractions,
  replanItinerary,
  type OverflowMode,
  type TravelMode,
} from './itineraryApi'
import { ATTRACTION_TYPE_LABELS, PRIORITY_OPTIONS, saveErrorMessage, type PriorityChoice } from './labels'
import { TimeInput } from './TimeInput'
import styles from './ItineraryForms.module.css'

const TRAVEL_MODE_OPTIONS: SegmentedOption<TravelMode>[] = [
  { value: 'driving', label: 'Car' },
  { value: 'walking', label: 'Walk' },
  { value: 'cycling', label: 'Bike' },
  { value: 'transit', label: 'Transit' },
]

const OVERFLOW_OPTIONS: SegmentedOption<OverflowMode>[] = [
  { value: 'keep', label: 'Keep all' },
  { value: 'unschedule', label: 'Leave lowest priority out' },
]

const PRIORITY_BY_LABEL: Record<Itinerary['days'][number]['items'][number]['priority'], PriorityChoice> = {
  high: '1',
  medium: '2',
  low: '3',
}

export type LockConflictReason = 'different_destination' | 'outside_trip_dates' | 'overlap'

export interface LockedVisitConflict {
  item: ItineraryItem
  day: string
  reason: LockConflictReason
}

export interface LockedVisitPartition {
  incompatible: LockedVisitConflict[]
  kept: { item: ItineraryItem; day: string }[]
}

/**
 * Partition locked visits of the current itinerary against the loaded destination catalog
 * and the latest trip date range (mirrors backend `_incompatible_locked_item_ids`).
 */
function partitionLockedVisits(
  current: Itinerary | undefined,
  attractions: Attraction[],
  trip?: TripRead,
  customPlaces: CustomPlaceRead[] = [],
): LockedVisitPartition {
  if (!current) {
    return { incompatible: [], kept: [] }
  }

  const catalogIds = new Set([
    ...attractions.map((attraction) => attraction.attraction_id),
    ...customPlaces.map((cp) => cp.attraction.attraction_id),
  ])
  const hasDateBounds = Boolean(trip?.start_date && trip?.end_date)
  const incompatible: LockedVisitConflict[] = []
  const candidates: { item: ItineraryItem; day: string }[] = []

  for (const day of current.days) {
    for (const item of day.items) {
      if (!item.locked) continue
      if (!catalogIds.has(item.attraction.attraction_id)) {
        incompatible.push({ item, day: day.date, reason: 'different_destination' })
      } else if (hasDateBounds && trip && (day.date < trip.start_date || day.date > trip.end_date)) {
        incompatible.push({ item, day: day.date, reason: 'outside_trip_dates' })
      } else {
        candidates.push({ item, day: day.date })
      }
    }
  }

  const overlappingIds = new Set<number>()
  for (let index = 0; index < candidates.length; index += 1) {
    const first = candidates[index]
    for (let nextIndex = index + 1; nextIndex < candidates.length; nextIndex += 1) {
      const second = candidates[nextIndex]
      if (
        first.day === second.day &&
        first.item.start_time < second.item.end_time &&
        second.item.start_time < first.item.end_time
      ) {
        overlappingIds.add(first.item.item_id)
        overlappingIds.add(second.item.item_id)
      }
    }
  }

  const kept: { item: ItineraryItem; day: string }[] = []
  for (const entry of candidates) {
    if (overlappingIds.has(entry.item.item_id)) {
      incompatible.push({ ...entry, reason: 'overlap' })
    } else {
      kept.push(entry)
    }
  }

  return { incompatible, kept }
}

function describeConflictReason(reason: LockConflictReason, trip?: TripRead): string {
  if (reason === 'different_destination') {
    return trip?.destination
      ? `Not in the ${trip.destination} attraction catalog`
      : 'Not in this destination catalog'
  }
  if (reason === 'outside_trip_dates') {
    return trip?.start_date && trip?.end_date
      ? `Outside updated trip dates (${formatDateRange(trip.start_date, trip.end_date)})`
      : 'Outside updated trip dates'
  }
  return 'Overlaps another locked visit on the same day'
}

interface GeneratePanelProps {
  tripId: number
  /** Current trip details so cross-city and date-shifted lock conflicts can be reviewed before replanning. */
  trip?: TripRead
  /** The itinerary shown now; undefined when none was generated yet. */
  current: Itinerary | undefined
  /** Trip-scoped custom places belonging to the current destination, if any. */
  customPlaces?: CustomPlaceRead[]
  /** Called with the newly saved version. */
  onGenerated: (itinerary: Itinerary) => void
  /** Called when saving failed, e.g. so the page can reload after a version conflict. */
  onFailed?: () => void
  /** Closes the panel without generating; no Cancel button when undefined. */
  onCancel?: () => void
}

/** Start values: the attractions of the current version (planned or left out) with their priorities. */
function initialSelection(current: Itinerary | undefined): Record<string, PriorityChoice> {
  const selection: Record<string, PriorityChoice> = {}
  for (const day of current?.days ?? []) {
    for (const item of day.items) {
      if (!item.locked) {
        selection[item.attraction.attraction_id] = PRIORITY_BY_LABEL[item.priority]
      }
    }
  }
  for (const entry of current?.unscheduled ?? []) {
    selection[entry.attraction.attraction_id] = PRIORITY_BY_LABEL[entry.priority]
  }
  return selection
}

/** Choose attractions, priorities, the daily time window and travel mode, then generate or explicitly replan. */
export function GeneratePanel({
  tripId,
  trip,
  current,
  customPlaces = [],
  onGenerated,
  onFailed,
  onCancel,
}: GeneratePanelProps) {
  const catalogScope = trip?.destination ? `${tripId}:${trip.destination}` : `${tripId}`
  const { data: attractions, error, isLoading, reload } = useApi(`itinerary-attractions-${catalogScope}`, () =>
    loadAllAttractions(tripId),
  )
  const [selection, setSelection] = useState(() => initialSelection(current))
  const [dayStart, setDayStart] = useState(current?.generation_input.day_start_time ?? DEFAULT_DAY_START)
  const [dayEnd, setDayEnd] = useState(current?.generation_input.day_end_time ?? DEFAULT_DAY_END)
  const [travelMode, setTravelMode] = useState<TravelMode>(
    current?.generation_input.travel_mode ?? DEFAULT_TRAVEL_MODE,
  )
  const [overflow, setOverflow] = useState<OverflowMode>(current?.generation_input.overflow ?? DEFAULT_OVERFLOW)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  if (isLoading) {
    return <LoadingState label="Loading attractions" rows={3} />
  }
  if (error || !attractions) {
    return <ErrorState title="Could not load attractions" message={error?.message ?? ''} onRetry={reload} />
  }

  const customAttractions = customPlaces.map((cp) => cp.attraction)
  const allAttractions: Attraction[] = [...customAttractions, ...attractions]
  const catalogIds = new Set(allAttractions.map((attraction) => attraction.attraction_id))
  const { incompatible, kept } = partitionLockedVisits(current, attractions, trip, customPlaces)
  const keptLockedIds = new Set(kept.map((entry) => entry.item.attraction.attraction_id))
  const releasedCatalogIds = new Set(
    incompatible
      .filter((entry) => catalogIds.has(entry.item.attraction.attraction_id))
      .map((entry) => entry.item.attraction.attraction_id),
  )

  // Drop stale selections from a previous destination catalog and exclude visits that stay locked.
  const effectiveEntries = Object.entries(selection).filter(
    ([attractionId]) => catalogIds.has(attractionId) && !keptLockedIds.has(attractionId),
  )
  const effectiveSelection = Object.fromEntries(effectiveEntries) as Record<string, PriorityChoice>
  const chosenCount = effectiveEntries.length
  const windowIsValid = dayEnd > dayStart
  const requiresLockRelease = Boolean(current && incompatible.length > 0)
  // Nothing to plan: no catalog/custom attractions and no compatible locked visits to keep.
  const hasNothingToPlan = allAttractions.length === 0 && keptLockedIds.size === 0

  function toggle(attractionId: string) {
    setSelection((previous) => {
      const next = { ...previous }
      if (attractionId in next) {
        delete next[attractionId]
      } else {
        next[attractionId] = 'auto'
      }
      return next
    })
  }

  async function submit() {
    setIsSaving(true)
    setSaveError(null)
    const chosenAttractions = effectiveEntries.map(([attractionId, priority]) =>
      priority === 'auto'
        ? { attraction_id: attractionId }
        : { attraction_id: attractionId, user_priority: Number(priority) },
    )

    try {
      if (requiresLockRelease && current) {
        const replanRequest: ReplanItineraryRequest = {
          expected_version: current.version,
          expected_trip_updated_at: trip?.updated_at ?? current.input_snapshot.updated_at,
          release_item_ids: incompatible.map((entry) => entry.item.item_id),
          preserve_locked: true,
          day_start_time: dayStart,
          day_end_time: dayEnd,
          travel_mode: travelMode,
          overflow,
          attractions: chosenAttractions,
        }
        onGenerated(await replanItinerary(tripId, replanRequest))
      } else {
        const request: GenerateItineraryRequest = {
          trip_id: tripId,
          expected_version: current?.version ?? 0,
          preserve_locked: true,
          day_start_time: dayStart,
          day_end_time: dayEnd,
          travel_mode: travelMode,
          overflow,
          attractions: chosenAttractions,
        }
        onGenerated(await generateItinerary(request))
      }
    } catch (failure) {
      setSaveError(saveErrorMessage(failure))
      onFailed?.()
    } finally {
      setIsSaving(false)
    }
  }

  const cardTitle = requiresLockRelease ? 'Review conflicting locks & replan' : 'Plan the days'

  return (
    <Card title={cardTitle}>
      <div className={styles.panel}>
        {requiresLockRelease && current && (
          <div className={styles.conflictBox} role="region" aria-label="Conflicting locked visits">
            <div className={styles.conflictBoxHeader}>
              <TriangleAlert size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>
                {pluralize(incompatible.length, 'locked visit')} cannot stay locked in the updated trip
              </span>
            </div>
            <ul className={styles.conflictReleaseList}>
              {incompatible.map((entry) => (
                <li key={entry.item.item_id} className={styles.conflictReleaseItem}>
                  <span className={styles.conflictReleaseName}>{entry.item.attraction.name}</span>
                  <span className={styles.conflictReleaseMeta}>
                    Was {formatWeekdayDate(entry.day)} · {formatTime(entry.item.start_time)}–
                    {formatTime(entry.item.end_time)} — {describeConflictReason(entry.reason, trip)}
                  </span>
                </li>
              ))}
            </ul>
            <p className={styles.conflictBoxNote}>
              {kept.length > 0
                ? `${pluralize(kept.length, 'compatible locked visit')} (${kept.map((entry) => entry.item.attraction.name).join(', ')}) will stay locked. `
                : 'No other locked visits remain in range. '}
              Confirm below to release only the conflicting locks above, or cancel to keep Version {current.version}{' '}
              unchanged.
            </p>
          </div>
        )}

        {allAttractions.length === 0 ? (
          <p className={styles.hint}>No attractions are listed for this destination yet.</p>
        ) : (
          <>
            <p className={styles.hint}>
              Choose the places you want to visit (including any custom places created for this trip). Choose none to
              let TAOAS pick places that match the trip&apos;s interests. Compatible locked visits are always kept.
            </p>
            <ul className={styles.attractionList} aria-label="Attractions">
              {allAttractions.map((attraction) => {
                const isLocked = keptLockedIds.has(attraction.attraction_id)
                const wasReleasedFromOldDates = releasedCatalogIds.has(attraction.attraction_id)
                const isChosen = attraction.attraction_id in effectiveSelection
                return (
                  <li key={attraction.attraction_id} className={styles.attraction}>
                    <label className={styles.attractionName}>
                      <input
                        type="checkbox"
                        checked={isChosen || isLocked}
                        disabled={isLocked}
                        onChange={() => toggle(attraction.attraction_id)}
                      />
                      <span>
                        {attraction.name}{' '}
                        {attraction.is_custom && (
                          <Badge tone="accent" icon={Sparkles}>
                            Custom
                          </Badge>
                        )}
                        <span className={styles.attractionMeta}>
                          {ATTRACTION_TYPE_LABELS[attraction.type]} · about {attraction.visit_duration_min} min
                          {isLocked ? ' · locked' : ''}
                          {wasReleasedFromOldDates ? ' · check to include on new dates' : ''}
                        </span>
                      </span>
                    </label>
                    {isChosen && (
                      <SegmentedControl
                        ariaLabel={`Priority of ${attraction.name}`}
                        options={PRIORITY_OPTIONS}
                        value={effectiveSelection[attraction.attraction_id]}
                        onChange={(priority) =>
                          setSelection((previous) => ({ ...previous, [attraction.attraction_id]: priority }))
                        }
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}

        <div className={styles.row}>
          <TimeInput label="Day starts" value={dayStart} onChange={setDayStart} />
          <TimeInput label="Day ends" value={dayEnd} onChange={setDayEnd} />
          <SegmentedControl
            ariaLabel="Travel mode"
            options={TRAVEL_MODE_OPTIONS}
            value={travelMode}
            onChange={setTravelMode}
          />
        </div>
        {!windowIsValid && <p className={styles.error}>The day must end after it starts.</p>}
        {travelMode === 'transit' && (
          <p className={styles.hint}>Public transport times may be unavailable from the route service.</p>
        )}

        <div className={styles.field}>
          <span className={styles.label}>If they do not all fit</span>
          <div className={styles.row}>
            <SegmentedControl
              ariaLabel="If they do not all fit"
              options={OVERFLOW_OPTIONS}
              value={overflow}
              onChange={setOverflow}
            />
          </div>
          <p className={styles.hint}>
            {overflow === 'keep'
              ? 'Every chosen attraction is planned; crowded days are shown as conflicts.'
              : 'The lowest-priority attractions that do not fit are listed as not scheduled.'}
          </p>
        </div>

        <div className={styles.row}>
          <Button
            variant="filled"
            icon={requiresLockRelease ? LockOpen : CalendarPlus}
            loading={isSaving}
            disabled={!windowIsValid || hasNothingToPlan}
            onClick={() => void submit()}
          >
            {requiresLockRelease
              ? `Release ${pluralize(incompatible.length, 'conflicting lock')} and replan`
              : chosenCount === 0
                ? 'Let TAOAS choose and generate'
                : `Generate with ${chosenCount} chosen`}
          </Button>
          {onCancel && (
            <Button variant="text" disabled={isSaving} onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
        <div>
          {saveError && (
            <p role="alert" className={styles.error}>
              {saveError}
            </p>
          )}
        </div>
      </div>
    </Card>
  )
}
