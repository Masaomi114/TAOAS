// Owner: itinerary teammate.
// Draggable stop card with inline 1-click micro-controls (±15m time, ±15m duration, lock, priority, delete).

import type { DragEvent } from 'react'
import {
  Clock,
  GripVertical,
  Info,
  Lock,
  LockOpen,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import type { ItineraryItem } from '../../api/client'
import { Badge, EstimatedBadge, UnavailableValue } from '../../components'
import { formatTime } from '../../lib/format'
import { ATTRACTION_TYPE_LABELS, DURATION_PRESETS_MIN, PRIORITY_LABELS, withSeconds } from './labels'
import styles from './ItineraryPage.module.css'

export interface StopCardProps {
  item: ItineraryItem
  dayDate: string
  isSelected: boolean
  hasConflict: boolean
  canEdit: boolean
  isDragging?: boolean
  onSelect: () => void
  onDragStart?: (itemId: number, event: DragEvent<HTMLElement>) => void
  onDragEnd?: () => void
  onNudgeTime?: (deltaMinutes: number) => void
  onSetStartTime?: (startTime: string) => void
  onAdjustDuration?: (nextDurationMin: number) => void
  onToggleLock?: () => void
  onChangePriority?: (priority: ItineraryItem['priority']) => void
  onEditCustomPlace?: () => void
  onInspectDetails?: () => void
  onRemove?: () => void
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

const PRIORITY_PILLS: { value: ItineraryItem['priority']; shortLabel: string }[] = [
  { value: 'high', shortLabel: 'High' },
  { value: 'medium', shortLabel: 'Med' },
  { value: 'low', shortLabel: 'Low' },
]

export function StopCard({
  item,
  isSelected,
  hasConflict,
  canEdit,
  isDragging = false,
  onSelect,
  onDragStart,
  onDragEnd,
  onNudgeTime,
  onSetStartTime,
  onAdjustDuration,
  onToggleLock,
  onChangePriority,
  onEditCustomPlace,
  onInspectDetails,
  onRemove,
}: StopCardProps) {
  const { attraction } = item

  const cardClasses = [
    styles.visitCard,
    isSelected ? styles.visitCardSelected : '',
    isDragging ? styles.visitCardDragging : '',
  ]
    .filter(Boolean)
    .join(' ')

  function handleCardDragStart(event: DragEvent<HTMLElement>) {
    if (!canEdit) {
      event.preventDefault()
      return
    }
    const target = event.target as HTMLElement | null
    if (target && target.closest('input, select, textarea, button:not([data-drag-handle="true"])')) {
      event.preventDefault()
      return
    }
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', String(item.item_id))
    }
    onDragStart?.(item.item_id, event)
  }

  return (
    <article
      className={cardClasses}
      data-stop-item-id={item.item_id}
      draggable={canEdit}
      onDragStart={handleCardDragStart}
      onDragEnd={() => onDragEnd?.()}
    >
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
          {item.travel_time_status === 'available' && item.travel_time_estimate && (
            <EstimatedBadge
              isEstimate={item.travel_time_estimate.is_estimate}
              source={item.travel_time_source}
            />
          )}
        </div>
      )}

      <div className={styles.stopTopRow}>
        {canEdit && (
          <button
            type="button"
            data-drag-handle="true"
            className={styles.dragHandleBtn}
            aria-label={`Drag ${attraction.name} to reorder`}
            title="Drag to reorder (or press Alt + Arrow keys)"
            onClick={onSelect}
          >
            <GripVertical size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}

        <div className={styles.stopTimePill}>
          <span className={styles.startTime}>{formatTime(item.start_time)}</span>
          <span className={styles.timeDash}>–</span>
          <span className={styles.endTime}>{formatTime(item.end_time)}</span>
        </div>

        <button
          type="button"
          className={styles.selectStopButton}
          aria-pressed={isSelected}
          onClick={onSelect}
        >
          <span className={styles.name}>{attraction.name}</span>
        </button>
      </div>

      <div className={styles.badges}>
        {attraction.is_custom && (
          <Badge tone="accent" icon={Sparkles}>
            Custom
          </Badge>
        )}
        {hasConflict && (
          <Badge tone="warning" icon={TriangleAlert}>
            Conflict
          </Badge>
        )}
        <Badge tone={item.priority === 'high' ? 'accent' : 'neutral'}>
          {PRIORITY_LABELS[item.priority]}
        </Badge>
        {item.locked && (
          <Badge icon={Lock} title="The generator will not move this visit">
            Locked
          </Badge>
        )}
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

      {attraction.notes && <p className={styles.customNoteText}>{attraction.notes}</p>}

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

      {isSelected && canEdit && (
        <div className={styles.microToolbar} role="group" aria-label={`Quick actions for ${attraction.name}`}>
          <div className={styles.microControlRow}>
            <div className={styles.stepperGroup}>
              <span className={styles.microGroupLabel}>Start</span>
              <button
                type="button"
                className={styles.stepperBtn}
                aria-label={`Start ${attraction.name} 15 minutes earlier`}
                title="Earlier (-15m · shortcut [ )"
                onClick={() => onNudgeTime?.(-15)}
              >
                <Minus size={13} strokeWidth={2} aria-hidden="true" />
                15m
              </button>
              <input
                type="time"
                step={60}
                aria-label={`Start time of ${attraction.name}`}
                className={styles.inlineTimeInput}
                value={item.start_time.slice(0, 5)}
                onChange={(e) => {
                  if (e.target.value) onSetStartTime?.(withSeconds(e.target.value))
                }}
              />
              <button
                type="button"
                className={styles.stepperBtn}
                aria-label={`Start ${attraction.name} 15 minutes later`}
                title="Later (+15m · shortcut ] )"
                onClick={() => onNudgeTime?.(15)}
              >
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                15m
              </button>
            </div>

            <div className={styles.stepperGroup}>
              <span className={styles.microGroupLabel}>Stay</span>
              <button
                type="button"
                className={styles.stepperBtn}
                disabled={attraction.visit_duration_min <= 15}
                aria-label={`Shorten ${attraction.name} stay by 15 minutes`}
                title="Shorter (-15m · shortcut Shift+[ )"
                onClick={() => onAdjustDuration?.(attraction.visit_duration_min - 15)}
              >
                <Minus size={13} strokeWidth={2} aria-hidden="true" />
              </button>
              <span className={styles.stepperValue}>{attraction.visit_duration_min}m</span>
              <button
                type="button"
                className={styles.stepperBtn}
                disabled={attraction.visit_duration_min >= 720}
                aria-label={`Extend ${attraction.name} stay by 15 minutes`}
                title="Longer (+15m · shortcut Shift+] )"
                onClick={() => onAdjustDuration?.(attraction.visit_duration_min + 15)}
              >
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
              </button>
              {DURATION_PRESETS_MIN.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={
                    attraction.visit_duration_min === preset
                      ? `${styles.microChip} ${styles.microChipActive}`
                      : styles.microChip
                  }
                  onClick={() => onAdjustDuration?.(preset)}
                >
                  {preset}m
                </button>
              ))}
            </div>
          </div>

          <div className={styles.microActionRow}>
            <button
              type="button"
              className={item.locked ? `${styles.microActionBtn} ${styles.microActionBtnActive}` : styles.microActionBtn}
              onClick={() => onToggleLock?.()}
              title="Shortcut: L"
            >
              {item.locked ? (
                <LockOpen size={14} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{item.locked ? 'Unlock' : 'Lock'}</span>
            </button>

            <div className={styles.priorityMiniSwitch} role="group" aria-label="Priority">
              {PRIORITY_PILLS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={item.priority === opt.value}
                  className={
                    item.priority === opt.value
                      ? `${styles.microChip} ${styles.microChipActive}`
                      : styles.microChip
                  }
                  onClick={() => onChangePriority?.(opt.value)}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>

            {attraction.is_custom && onEditCustomPlace && (
              <button
                type="button"
                className={styles.microActionBtn}
                onClick={onEditCustomPlace}
              >
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Edit place</span>
              </button>
            )}

            {onInspectDetails && (
              <button
                type="button"
                className={styles.microActionBtn}
                onClick={onInspectDetails}
              >
                <Info size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Details</span>
              </button>
            )}

            {onRemove && (
              <button
                type="button"
                className={`${styles.microActionBtn} ${styles.microActionBtnDanger}`}
                onClick={onRemove}
                title="Shortcut: Delete"
              >
                <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  )
}
