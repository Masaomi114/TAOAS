// Owner: itinerary teammate.

import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import type { GenerateItineraryRequest, Itinerary } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, Card, ErrorState, LoadingState, SegmentedControl, type SegmentedOption } from '../../components'
import {
  DEFAULT_DAY_END,
  DEFAULT_DAY_START,
  DEFAULT_OVERFLOW,
  DEFAULT_TRAVEL_MODE,
  generateItinerary,
  loadAllAttractions,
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

interface GeneratePanelProps {
  tripId: number
  /** The itinerary shown now; undefined when none was generated yet. */
  current: Itinerary | undefined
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

/** Choose attractions, priorities, the daily time window and travel mode, then generate. */
export function GeneratePanel({ tripId, current, onGenerated, onFailed, onCancel }: GeneratePanelProps) {
  const { data: attractions, error, isLoading, reload } = useApi(`itinerary-attractions-${tripId}`, () =>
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

  const lockedIds = new Set(
    (current?.days ?? []).flatMap((day) => day.items.filter((item) => item.locked)).map((item) => item.attraction.attraction_id),
  )
  const chosenCount = Object.keys(selection).length
  const windowIsValid = dayEnd > dayStart
  // Nothing to plan: no catalog attractions and no locked visits to keep.
  const hasNothingToPlan = attractions.length === 0 && lockedIds.size === 0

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
    const request: GenerateItineraryRequest = {
      trip_id: tripId,
      expected_version: current?.version ?? 0,
      preserve_locked: true,
      day_start_time: dayStart,
      day_end_time: dayEnd,
      travel_mode: travelMode,
      overflow,
      attractions: Object.entries(selection).map(([attractionId, priority]) =>
        priority === 'auto'
          ? { attraction_id: attractionId }
          : { attraction_id: attractionId, user_priority: Number(priority) },
      ),
    }
    try {
      onGenerated(await generateItinerary(request))
    } catch (failure) {
      setSaveError(saveErrorMessage(failure))
      onFailed?.()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card title="Plan the days">
      <div className={styles.panel}>
        {attractions.length === 0 ? (
          <p className={styles.hint}>No attractions are listed for this destination yet.</p>
        ) : (
          <>
            <p className={styles.hint}>
              Choose the places you want to visit. Choose none to let TAOAS pick places that match the trip's
              interests. Locked visits are always kept.
            </p>
            <ul className={styles.attractionList} aria-label="Attractions">
              {attractions.map((attraction) => {
                const isLocked = lockedIds.has(attraction.attraction_id)
                const isChosen = attraction.attraction_id in selection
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
                        {attraction.name}
                        <span className={styles.attractionMeta}>
                          {ATTRACTION_TYPE_LABELS[attraction.type]} · about {attraction.visit_duration_min} min
                          {isLocked ? ' · locked' : ''}
                        </span>
                      </span>
                    </label>
                    {isChosen && (
                      <SegmentedControl
                        ariaLabel={`Priority of ${attraction.name}`}
                        options={PRIORITY_OPTIONS}
                        value={selection[attraction.attraction_id]}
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
            variant="primary"
            icon={CalendarPlus}
            loading={isSaving}
            disabled={!windowIsValid || hasNothingToPlan}
            onClick={submit}
          >
            {chosenCount === 0 ? 'Let TAOAS choose and generate' : `Generate with ${chosenCount} chosen`}
          </Button>
          {onCancel && (
            <Button variant="plain" disabled={isSaving} onClick={onCancel}>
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
