// Owner: itinerary teammate.
// 3-Day parallel Kanban timeline board with drag-and-drop drop slots and inline QuickAddBar.

import { useState, type DragEvent } from 'react'
import type { Attraction, CustomPlaceRead, ItineraryDay, ItineraryItem } from '../../api/client'
import { formatWeekdayDate, pluralize } from '../../lib/format'
import { QuickAddBar } from './QuickAddBar'
import { StopCard } from './StopCard'
import styles from './ItineraryPage.module.css'

export interface ItineraryBoardProps {
  visibleDays: { day: ItineraryDay; dayNumber: number }[]
  selectedItemId: number | null
  activeDayDate: string
  conflictItemIds: Set<number>
  canEdit: boolean
  draggingItemId: number | null
  expandedQuickAddDay: string | null
  attractions: Attraction[]
  customPlaces: CustomPlaceRead[]
  plannedCatalogDays: Map<string, number>
  onSelectStop: (itemId: number, dayDate: string) => void
  onFocusDay: (dayDate: string) => void
  onExpandQuickAdd: (dayDate: string | null) => void
  onDragStartStop: (itemId: number) => void
  onDragEndStop: () => void
  onDropStopAt: (itemId: number, targetDayDate: string, targetIndex: number) => void
  onNudgeTime: (itemId: number, deltaMinutes: number) => void
  onSetStartTime: (itemId: number, startTime: string) => void
  onAdjustDuration: (itemId: number, nextDurationMin: number) => void
  onToggleLock: (item: ItineraryItem) => void
  onChangePriority: (itemId: number, priority: ItineraryItem['priority']) => void
  onEditCustomPlace: (item: ItineraryItem) => void
  onInspectDetails: (itemId: number) => void
  onRemoveStop: (itemId: number) => void
  onAddPlaceToDay: (attraction: Attraction, dayDate: string) => void
  onQuickCreateCustom: (name: string, dayDate: string) => Promise<void>
  onOpenCustomDetails: (initialName: string, dayDate: string) => void
  onJumpToPlanned: (attractionId: string) => void
}

interface DropTargetState {
  dayDate: string
  index: number
}

export function ItineraryBoard({
  visibleDays,
  selectedItemId,
  activeDayDate,
  conflictItemIds,
  canEdit,
  draggingItemId,
  expandedQuickAddDay,
  attractions,
  customPlaces,
  plannedCatalogDays,
  onSelectStop,
  onFocusDay,
  onExpandQuickAdd,
  onDragStartStop,
  onDragEndStop,
  onDropStopAt,
  onNudgeTime,
  onSetStartTime,
  onAdjustDuration,
  onToggleLock,
  onChangePriority,
  onEditCustomPlace,
  onInspectDetails,
  onRemoveStop,
  onAddPlaceToDay,
  onQuickCreateCustom,
  onOpenCustomDetails,
  onJumpToPlanned,
}: ItineraryBoardProps) {
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null)

  function resolveDraggedId(event: DragEvent<HTMLElement>): number | null {
    if (draggingItemId !== null) return draggingItemId
    const raw = event.dataTransfer?.getData('text/plain')
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed !== 0 ? parsed : null
  }

  function handleSlotDragOver(event: DragEvent<HTMLElement>, dayDate: string, index: number) {
    if (!canEdit) return
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move'
    }
    if (dropTarget?.dayDate !== dayDate || dropTarget?.index !== index) {
      setDropTarget({ dayDate, index })
    }
  }

  function handleSlotDrop(event: DragEvent<HTMLElement>, dayDate: string, index: number) {
    if (!canEdit) return
    event.preventDefault()
    event.stopPropagation()
    setDropTarget(null)
    const itemId = resolveDraggedId(event)
    if (itemId !== null) {
      onDropStopAt(itemId, dayDate, index)
    }
  }

  const colCount = Math.max(1, Math.min(3, visibleDays.length))
  const boardClassName = [
    styles.kanbanBoard,
    colCount === 1 ? styles.kanbanBoardOne : '',
    colCount === 2 ? styles.kanbanBoardTwo : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={boardClassName} role="region" aria-label="Multi-day itinerary board">
      {visibleDays.map(({ day, dayNumber }) => {
        const isActiveColumn = day.date === activeDayDate
        const isEndDropActive =
          dropTarget?.dayDate === day.date && dropTarget.index === day.items.length

        return (
          <section
            key={day.date}
            data-board-day={day.date}
            aria-label={`Day ${dayNumber} · ${formatWeekdayDate(day.date)}`}
            className={
              isActiveColumn ? `${styles.dayColumn} ${styles.dayColumnActive}` : styles.dayColumn
            }
            onClick={() => onFocusDay(day.date)}
            onDragOver={(e) => handleSlotDragOver(e, day.date, day.items.length)}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDropTarget((prev) => (prev?.dayDate === day.date ? null : prev))
              }
            }}
            onDrop={(e) => handleSlotDrop(e, day.date, day.items.length)}
          >
            <header className={styles.dayColumnHeader}>
              <div className={styles.dayColumnHeading}>
                <h3 className={styles.dayTitle}>
                  Day {dayNumber}
                  <span className={styles.dayDate}>{formatWeekdayDate(day.date)}</span>
                </h3>
              </div>
              <span className={styles.dayCount}>{pluralize(day.items.length, 'visit')}</span>
            </header>

            <div className={styles.dayColumnBody}>
              {day.items.length === 0 ? (
                <div
                  data-drop-day={day.date}
                  data-drop-index={0}
                  className={
                    isEndDropActive
                      ? `${styles.emptyDayDrop} ${styles.emptyDayDropActive}`
                      : styles.emptyDayDrop
                  }
                  onDragOver={(e) => handleSlotDragOver(e, day.date, 0)}
                  onDrop={(e) => handleSlotDrop(e, day.date, 0)}
                >
                  <p className={styles.emptyDayText}>
                    {draggingItemId !== null && canEdit
                      ? 'Drop here to schedule on this day'
                      : 'Nothing planned for this day.'}
                  </p>
                </div>
              ) : (
                <ol className={styles.columnCardList}>
                  {day.items.map((item, idx) => {
                    const isSlotBeforeActive =
                      dropTarget?.dayDate === day.date && dropTarget.index === idx
                    return (
                      <li key={item.item_id} className={styles.columnCardEntry}>
                        {canEdit && (
                          <div
                            data-drop-day={day.date}
                            data-drop-index={idx}
                            className={
                              isSlotBeforeActive
                                ? `${styles.dropSlot} ${styles.dropSlotActive}`
                                : draggingItemId !== null
                                  ? `${styles.dropSlot} ${styles.dropSlotArmed}`
                                  : styles.dropSlot
                            }
                            onDragOver={(e) => handleSlotDragOver(e, day.date, idx)}
                            onDrop={(e) => handleSlotDrop(e, day.date, idx)}
                          />
                        )}
                        <StopCard
                          item={item}
                          dayDate={day.date}
                          isSelected={selectedItemId === item.item_id}
                          hasConflict={conflictItemIds.has(item.item_id)}
                          canEdit={canEdit}
                          isDragging={draggingItemId === item.item_id}
                          onSelect={() => onSelectStop(item.item_id, day.date)}
                          onDragStart={(id) => onDragStartStop(id)}
                          onDragEnd={() => {
                            setDropTarget(null)
                            onDragEndStop()
                          }}
                          onNudgeTime={(delta) => onNudgeTime(item.item_id, delta)}
                          onSetStartTime={(t) => onSetStartTime(item.item_id, t)}
                          onAdjustDuration={(d) => onAdjustDuration(item.item_id, d)}
                          onToggleLock={() => onToggleLock(item)}
                          onChangePriority={(p) => onChangePriority(item.item_id, p)}
                          onEditCustomPlace={() => onEditCustomPlace(item)}
                          onInspectDetails={() => onInspectDetails(item.item_id)}
                          onRemove={() => onRemoveStop(item.item_id)}
                        />
                      </li>
                    )
                  })}
                  {canEdit && (
                    <li className={styles.columnTailDropEntry}>
                      <div
                        data-drop-day={day.date}
                        data-drop-index={day.items.length}
                        className={
                          isEndDropActive
                            ? `${styles.dropSlot} ${styles.dropSlotActive}`
                            : draggingItemId !== null
                              ? `${styles.dropSlot} ${styles.dropSlotArmed}`
                              : styles.dropSlot
                        }
                        onDragOver={(e) => handleSlotDragOver(e, day.date, day.items.length)}
                        onDrop={(e) => handleSlotDrop(e, day.date, day.items.length)}
                      />
                    </li>
                  )}
                </ol>
              )}

              {canEdit && (
                <QuickAddBar
                  dayDate={day.date}
                  dayNumber={dayNumber}
                  attractions={attractions}
                  customPlaces={customPlaces}
                  plannedCatalogDays={plannedCatalogDays}
                  isExpanded={expandedQuickAddDay === day.date}
                  onExpandChange={(open) => onExpandQuickAdd(open ? day.date : null)}
                  onAddPlace={onAddPlaceToDay}
                  onQuickCreateCustom={onQuickCreateCustom}
                  onOpenCustomDetails={onOpenCustomDetails}
                  onJumpToPlanned={onJumpToPlanned}
                />
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
