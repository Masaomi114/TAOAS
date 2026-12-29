// Owner: itinerary teammate.
// Top day-pill navigation bar & cross-page drag-and-drop drop targets for >3-day trips.

import { useEffect, useRef, useState, type DragEvent } from 'react'
import { ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react'
import type { ItineraryDay } from '../../api/client'
import { Button } from '../../components'
import { formatWeekdayDate } from '../../lib/format'
import styles from './ItineraryPage.module.css'

export interface ItineraryDayStripProps {
  days: ItineraryDay[]
  conflictDays: Set<string>
  pageStart: number
  daysPerPage: number
  activeDayDate: string
  draggingItemId: number | null
  canEdit: boolean
  onSelectDay: (dayIndex: number, dayDate: string) => void
  onPageChange: (nextPageStart: number) => void
  onDropOnDayPill: (itemId: number, targetDayDate: string) => void
}

const HOVER_PAGE_FLIP_MS = 500

export function ItineraryDayStrip({
  days,
  conflictDays,
  pageStart,
  daysPerPage,
  activeDayDate,
  draggingItemId,
  canEdit,
  onSelectDay,
  onPageChange,
  onDropOnDayPill,
}: ItineraryDayStripProps) {
  const [dragOverDate, setDragOverDate] = useState<string | null>(null)
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const maxStart = Math.max(0, days.length - daysPerPage)
  const hasPaging = days.length > daysPerPage

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current)
    }
  }, [])

  function clearHoverTimer() {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }

  function resolveDraggedId(event: DragEvent<HTMLElement>): number | null {
    if (draggingItemId !== null) return draggingItemId
    const raw = event.dataTransfer?.getData('text/plain')
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed !== 0 ? parsed : null
  }

  function handlePillDragEnter(dayIndex: number, dayDate: string) {
    if (!canEdit) return
    setDragOverDate(dayDate)
    clearHoverTimer()
    const isVisible = dayIndex >= pageStart && dayIndex < pageStart + daysPerPage
    if (!isVisible && hasPaging) {
      hoverTimerRef.current = setTimeout(() => {
        const targetStart = Math.min(maxStart, Math.max(0, dayIndex - 1))
        onPageChange(targetStart)
      }, HOVER_PAGE_FLIP_MS)
    }
  }

  function handlePillDragOver(event: DragEvent<HTMLButtonElement>, dayDate: string) {
    if (!canEdit) return
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move'
    }
    if (dragOverDate !== dayDate) {
      setDragOverDate(dayDate)
    }
  }

  function handlePillDragLeave(dayDate: string) {
    if (dragOverDate === dayDate) {
      setDragOverDate(null)
    }
    clearHoverTimer()
  }

  function handlePillDrop(event: DragEvent<HTMLButtonElement>, dayIndex: number, dayDate: string) {
    if (!canEdit) return
    event.preventDefault()
    clearHoverTimer()
    setDragOverDate(null)
    const itemId = resolveDraggedId(event)
    if (itemId !== null) {
      onDropOnDayPill(itemId, dayDate)
      if (dayIndex < pageStart || dayIndex >= pageStart + daysPerPage) {
        onPageChange(Math.min(maxStart, Math.max(0, dayIndex - 1)))
      }
    }
  }

  if (days.length <= 1) return null

  return (
    <div className={styles.dayStripBar} role="navigation" aria-label="Trip days">
      {hasPaging && (
        <Button
          variant="text"
          size="small"
          icon={ChevronLeft}
          disabled={pageStart === 0}
          aria-label="Show previous days"
          onClick={() => onPageChange(Math.max(0, pageStart - daysPerPage))}
        >
          Prev
        </Button>
      )}

      <div className={styles.dayPillTrack}>
        {days.map((day, idx) => {
          const isVisibleInBoard = idx >= pageStart && idx < pageStart + daysPerPage
          const isActive = day.date === activeDayDate
          const isDropTarget = dragOverDate === day.date
          const hasConflict = conflictDays.has(day.date)
          const pillClasses = [
            styles.dayPill,
            isVisibleInBoard ? styles.dayPillVisible : '',
            isActive ? styles.dayPillActive : '',
            draggingItemId !== null && canEdit ? styles.dayPillDroppable : '',
            isDropTarget ? styles.dayPillDropHover : '',
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <button
              key={day.date}
              type="button"
              className={pillClasses}
              data-day-pill={day.date}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => onSelectDay(idx, day.date)}
              onDragEnter={() => handlePillDragEnter(idx, day.date)}
              onDragOver={(e) => handlePillDragOver(e, day.date)}
              onDragLeave={() => handlePillDragLeave(day.date)}
              onDrop={(e) => handlePillDrop(e, idx, day.date)}
            >
              <span className={styles.dayPillTitle}>Day {idx + 1}</span>
              <span className={styles.dayPillDate}>{formatWeekdayDate(day.date)}</span>
              <span className={styles.dayPillCount}>{day.items.length}</span>
              {hasConflict && (
                <TriangleAlert
                  size={13}
                  strokeWidth={2}
                  className={styles.dayPillWarnIcon}
                  aria-label="Has schedule conflict"
                />
              )}
            </button>
          )
        })}
      </div>

      {hasPaging && (
        <div className={styles.dayStripPagerMeta}>
          <span className={styles.dayStripWindowLabel}>
            Day {pageStart + 1}–{Math.min(days.length, pageStart + daysPerPage)} of {days.length}
          </span>
          <Button
            variant="text"
            size="small"
            icon={ChevronRight}
            disabled={pageStart >= maxStart}
            aria-label="Show next days"
            onClick={() => onPageChange(Math.min(maxStart, pageStart + daysPerPage))}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  )
}
