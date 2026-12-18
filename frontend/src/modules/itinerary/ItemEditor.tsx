// Owner: itinerary teammate.

import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Lock, LockOpen, Pencil, Trash2 } from 'lucide-react'
import type { ItineraryItem } from '../../api/client'
import { Button } from '../../components'
import { formatWeekdayDate } from '../../lib/format'
import { TimeInput } from './TimeInput'
import styles from './ItineraryForms.module.css'

/** The changes one save may send; expected_version is added by the page. */
export interface ItemChanges {
  day?: string
  start_time?: string
  locked?: boolean
}

interface ItemEditorProps {
  item: ItineraryItem
  /** The date the item is on now. */
  day: string
  /** Every date of the trip, for moving the item. */
  dates: string[]
  /** Saves the changes; rejects with an error message the editor shows. */
  onSave: (changes: ItemChanges) => Promise<void>
  /** Removes the visit; rejects with an error message. No Remove button when undefined. */
  onRemove?: () => Promise<void>
}

/** Lock/unlock a visit, move it to another time or day, or remove it. */
export function ItemEditor({ item, day, dates, onSave, onRemove }: ItemEditorProps) {
  const dayFieldId = useId()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [newDay, setNewDay] = useState(day)
  const [newStart, setNewStart] = useState(item.start_time)
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false)

  function restoreTriggerFocus(target: 'move' | 'remove') {
    queueMicrotask(() => {
      rootRef.current?.querySelector<HTMLButtonElement>(`[data-editor-trigger="${target}"]`)?.focus()
    })
  }

  async function save(changes: ItemChanges) {
    setIsSaving(true)
    setError(null)
    try {
      await onSave(changes)
      setIsEditing(false)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the change.')
    } finally {
      setIsSaving(false)
    }
  }

  async function remove() {
    if (!onRemove) return
    setIsSaving(true)
    setError(null)
    try {
      await onRemove()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not remove the visit.')
      setIsConfirmingRemove(false)
    } finally {
      setIsSaving(false)
    }
  }

  /** Open the move form with the item's current day and time (they may have changed since the last move). */
  function startEditing() {
    setNewDay(day)
    setNewStart(item.start_time)
    setError(null)
    setIsConfirmingRemove(false)
    setIsEditing(true)
  }

  function cancelEditing() {
    setIsEditing(false)
    setNewDay(day)
    setNewStart(item.start_time)
    setError(null)
    restoreTriggerFocus('move')
  }

  function cancelConfirmRemove() {
    setIsConfirmingRemove(false)
    restoreTriggerFocus('remove')
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape' || isSaving) return
    if (isEditing) {
      event.stopPropagation()
      cancelEditing()
    } else if (isConfirmingRemove) {
      event.stopPropagation()
      cancelConfirmRemove()
    }
  }

  function saveMove() {
    const changes: ItemChanges = {}
    if (newDay !== day) changes.day = newDay
    if (newStart !== item.start_time) changes.start_time = newStart
    void save(changes)
  }

  return (
    <div ref={rootRef} className={styles.editor} onKeyDown={handleKeyDown}>
      <div className={styles.row}>
        <Button
          variant="tonal"
          icon={item.locked ? LockOpen : Lock}
          loading={isSaving && !isEditing}
          onClick={() => void save({ locked: !item.locked })}
        >
          {item.locked ? 'Unlock' : 'Lock'}
        </Button>
        {!isEditing && (
          <Button data-editor-trigger="move" variant="outlined" icon={Pencil} onClick={startEditing}>
            Move
          </Button>
        )}
        {onRemove && !isEditing && !isConfirmingRemove && (
          <Button
            data-editor-trigger="remove"
            variant="text"
            icon={Trash2}
            onClick={() => setIsConfirmingRemove(true)}
          >
            Remove
          </Button>
        )}
      </div>
      {isConfirmingRemove && (
        <div className={styles.confirmBox}>
          <p className={styles.hint}>Remove {item.attraction.name} from the itinerary? Older versions keep it.</p>
          <div className={styles.row}>
            <Button variant="tonal" icon={Trash2} loading={isSaving} onClick={() => void remove()}>
              Remove visit
            </Button>
            <Button variant="text" onClick={cancelConfirmRemove}>
              Keep
            </Button>
          </div>
        </div>
      )}
      {item.locked && (
        <p className={styles.hint}>Locked visits stay at this day and time when the itinerary is generated again.</p>
      )}

      {isEditing && (
        <div className={styles.moveBox}>
          <div className={styles.row}>
            <div className={styles.field}>
              <label htmlFor={dayFieldId} className={styles.label}>
                Day
              </label>
              <select
                id={dayFieldId}
                className={styles.input}
                value={newDay}
                onChange={(event) => setNewDay(event.target.value)}
              >
                {dates.map((date, index) => (
                  <option key={date} value={date}>
                    Day {index + 1} · {formatWeekdayDate(date)}
                  </option>
                ))}
              </select>
            </div>
            <TimeInput label="Start time" value={newStart} onChange={setNewStart} />
          </div>
          <div className={styles.row}>
            <Button variant="filled" loading={isSaving} onClick={saveMove}>
              Save
            </Button>
            <Button variant="text" onClick={cancelEditing}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  )
}
