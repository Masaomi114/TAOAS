// Owner: itinerary teammate.

import { useId, useState } from 'react'
import { MapPinPlus } from 'lucide-react'
import type { ItemCreate, Itinerary } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, Card, ErrorState, LoadingState, SegmentedControl, type SegmentedOption } from '../../components'
import { formatWeekdayDate } from '../../lib/format'
import { addItem, loadAllAttractions } from './itineraryApi'
import { ATTRACTION_TYPE_LABELS, PRIORITY_OPTIONS, saveErrorMessage, type PriorityChoice } from './labels'
import { TimeInput } from './TimeInput'
import styles from './ItineraryForms.module.css'

/** "best": the planner picks a free time on the chosen day; "exact": the traveller picks it. */
type TimeChoice = 'best' | 'exact'

const TIME_OPTIONS: SegmentedOption<TimeChoice>[] = [
  { value: 'best', label: 'Best free time' },
  { value: 'exact', label: 'Choose a time' },
]

/** The day select's value for "let the planner choose the day". */
const ANY_DAY = ''

interface AddVisitPanelProps {
  tripId: number
  /** The current version the visit is added to. */
  current: Itinerary
  /** Called with the newly saved version. */
  onAdded: (itinerary: Itinerary) => void
  /** Called when saving failed, e.g. so the page can reload after a version conflict. */
  onFailed?: () => void
  onCancel: () => void
}

/** Add one place to the current itinerary without planning everything again. */
export function AddVisitPanel({ tripId, current, onAdded, onFailed, onCancel }: AddVisitPanelProps) {
  const placeFieldId = useId()
  const dayFieldId = useId()
  const { data: attractions, error, isLoading, reload } = useApi(`itinerary-attractions-${tripId}`, () =>
    loadAllAttractions(tripId),
  )
  const [attractionId, setAttractionId] = useState('')
  const [day, setDay] = useState(ANY_DAY)
  const [timeChoice, setTimeChoice] = useState<TimeChoice>('best')
  const [startTime, setStartTime] = useState(current.generation_input.day_start_time)
  const [priority, setPriority] = useState<PriorityChoice>('auto')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  if (isLoading) {
    return <LoadingState label="Loading attractions" rows={3} />
  }
  if (error || !attractions) {
    return <ErrorState title="Could not load attractions" message={error?.message ?? ''} onRetry={reload} />
  }

  const planned = new Set(current.days.flatMap((tripDay) => tripDay.items.map((item) => item.attraction.attraction_id)))
  const available = attractions.filter((attraction) => !planned.has(attraction.attraction_id))
  const usesExactTime = day !== ANY_DAY && timeChoice === 'exact'

  async function submit() {
    setIsSaving(true)
    setSaveError(null)
    const request: ItemCreate = {
      expected_version: current.version,
      attraction_id: attractionId,
      day: day === ANY_DAY ? null : day,
      start_time: usesExactTime ? startTime : null,
      user_priority: priority === 'auto' ? null : Number(priority),
    }
    try {
      onAdded(await addItem(tripId, request))
    } catch (failure) {
      setSaveError(saveErrorMessage(failure))
      onFailed?.()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card title="Add a place">
      <div className={styles.panel}>
        {available.length === 0 ? (
          <p className={styles.hint}>Every place of this destination is already in the itinerary.</p>
        ) : (
          <>
            <div className={styles.field}>
              <label htmlFor={placeFieldId} className={styles.label}>
                Place
              </label>
              <select
                id={placeFieldId}
                className={styles.input}
                value={attractionId}
                onChange={(event) => setAttractionId(event.target.value)}
              >
                <option value="">Choose a place…</option>
                {available.map((attraction) => (
                  <option key={attraction.attraction_id} value={attraction.attraction_id}>
                    {attraction.name} · {ATTRACTION_TYPE_LABELS[attraction.type]} · about{' '}
                    {attraction.visit_duration_min} min
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.row}>
              <div className={styles.field}>
                <label htmlFor={dayFieldId} className={styles.label}>
                  Day
                </label>
                <select
                  id={dayFieldId}
                  className={styles.input}
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                >
                  <option value={ANY_DAY}>Best free day</option>
                  {current.days.map((tripDay, index) => (
                    <option key={tripDay.date} value={tripDay.date}>
                      Day {index + 1} · {formatWeekdayDate(tripDay.date)}
                    </option>
                  ))}
                </select>
              </div>
              {day !== ANY_DAY && (
                <SegmentedControl ariaLabel="Time" options={TIME_OPTIONS} value={timeChoice} onChange={setTimeChoice} />
              )}
              {usesExactTime && <TimeInput label="Start time" value={startTime} onChange={setStartTime} />}
            </div>

            <div className={styles.field}>
              <span className={styles.label}>Priority</span>
              <div className={styles.row}>
                <SegmentedControl ariaLabel="Priority" options={PRIORITY_OPTIONS} value={priority} onChange={setPriority} />
              </div>
            </div>

            <p className={styles.hint}>
              Added places are locked, so planning again keeps them. A day with more than four visits is shown as a
              conflict.
            </p>
          </>
        )}

        <div className={styles.row}>
          <Button
            variant="primary"
            icon={MapPinPlus}
            loading={isSaving}
            disabled={attractionId === ''}
            onClick={() => void submit()}
          >
            Add to itinerary
          </Button>
          <Button variant="plain" onClick={onCancel}>
            Cancel
          </Button>
        </div>
        {saveError && (
          <p role="alert" className={styles.error}>
            {saveError}
          </p>
        )}
      </div>
    </Card>
  )
}
