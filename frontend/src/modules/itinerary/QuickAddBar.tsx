// Owner: itinerary teammate.
// Inline & keyboard-activated Search-to-Add combobox with 1-Enter custom place creation.

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { MapPinPlus, Plus, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import type { Attraction, CustomPlaceRead } from '../../api/client'
import { Badge, Button } from '../../components'
import { ATTRACTION_TYPE_LABELS } from './labels'
import styles from './ItineraryPage.module.css'

export interface QuickAddBarProps {
  dayDate: string
  dayNumber: number
  attractions: Attraction[]
  customPlaces: CustomPlaceRead[]
  /** Catalog attraction_id -> 1-based dayNumber where it is already scheduled. */
  plannedCatalogDays: Map<string, number>
  isExpanded: boolean
  onExpandChange: (expanded: boolean) => void
  onAddPlace: (attraction: Attraction, dayDate: string) => void
  onQuickCreateCustom: (name: string, dayDate: string) => Promise<void>
  onOpenCustomDetails: (initialName: string, dayDate: string) => void
  onJumpToPlanned?: (attractionId: string) => void
}

type SuggestionEntry =
  | { kind: 'place'; attraction: Attraction; plannedDay: number | null }
  | { kind: 'create_custom'; name: string }

/** Searchable quick-add bar for one day column: add catalog/custom places or create a custom place on Enter. */
export function QuickAddBar({
  dayDate,
  dayNumber,
  attractions,
  customPlaces,
  plannedCatalogDays,
  isExpanded,
  onExpandChange,
  onAddPlace,
  onQuickCreateCustom,
  onOpenCustomDetails,
  onJumpToPlanned,
}: QuickAddBarProps) {
  const inputId = useId()
  const listboxId = useId()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [isCreating, setIsCreating] = useState(false)

  useEffect(() => {
    if (isExpanded) {
      queueMicrotask(() => {
        inputRef.current?.focus()
      })
    }
  }, [isExpanded])

  function closeQuickAdd() {
    setQuery('')
    setActiveIndex(0)
    onExpandChange(false)
  }

  const trimmed = query.trim()

  const suggestions = useMemo<SuggestionEntry[]>(() => {
    const needle = trimmed.toLowerCase()
    const customEntries: SuggestionEntry[] = customPlaces
      .filter(
        (cp) =>
          !needle ||
          cp.attraction.name.toLowerCase().includes(needle) ||
          ATTRACTION_TYPE_LABELS[cp.attraction.type].toLowerCase().includes(needle),
      )
      .slice(0, 6)
      .map((cp) => ({ kind: 'place', attraction: cp.attraction, plannedDay: null }))

    const catalogEntries: SuggestionEntry[] = attractions
      .filter(
        (attr) =>
          !needle ||
          attr.name.toLowerCase().includes(needle) ||
          ATTRACTION_TYPE_LABELS[attr.type].toLowerCase().includes(needle),
      )
      .sort((a, b) => {
        const aPlanned = plannedCatalogDays.has(a.attraction_id) ? 1 : 0
        const bPlanned = plannedCatalogDays.has(b.attraction_id) ? 1 : 0
        if (aPlanned !== bPlanned) return aPlanned - bPlanned
        if (needle) {
          const aStarts = a.name.toLowerCase().startsWith(needle) ? 0 : 1
          const bStarts = b.name.toLowerCase().startsWith(needle) ? 0 : 1
          if (aStarts !== bStarts) return aStarts - bStarts
        }
        return a.name.localeCompare(b.name)
      })
      .slice(0, 8)
      .map((attr) => ({
        kind: 'place',
        attraction: attr,
        plannedDay: plannedCatalogDays.get(attr.attraction_id) ?? null,
      }))

    const list: SuggestionEntry[] = [...customEntries, ...catalogEntries]
    if (trimmed.length > 0) {
      const hasExactAvailable = list.some(
        (entry) =>
          entry.kind === 'place' &&
          entry.plannedDay === null &&
          entry.attraction.name.toLowerCase() === needle,
      )
      const createEntry: SuggestionEntry = { kind: 'create_custom', name: trimmed }
      if (!hasExactAvailable && list.length === 0) {
        return [createEntry]
      }
      return [...list, createEntry]
    }
    return list
  }, [attractions, customPlaces, plannedCatalogDays, trimmed])

  const safeIndex = suggestions.length === 0 ? -1 : Math.min(activeIndex, suggestions.length - 1)

  async function activateEntry(entry: SuggestionEntry) {
    if (isCreating) return
    if (entry.kind === 'create_custom') {
      setIsCreating(true)
      try {
        await onQuickCreateCustom(entry.name, dayDate)
        setQuery('')
        setActiveIndex(0)
      } finally {
        setIsCreating(false)
      }
      return
    }
    if (entry.plannedDay !== null) {
      onJumpToPlanned?.(entry.attraction.attraction_id)
      closeQuickAdd()
      return
    }
    onAddPlace(entry.attraction, dayDate)
    setQuery('')
    setActiveIndex(0)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeQuickAdd()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (suggestions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % suggestions.length)
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (suggestions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length)
      }
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey && trimmed.length > 0) {
        onOpenCustomDetails(trimmed, dayDate)
        return
      }
      if (safeIndex >= 0 && suggestions[safeIndex]) {
        void activateEntry(suggestions[safeIndex])
      } else if (trimmed.length > 0) {
        void activateEntry({ kind: 'create_custom', name: trimmed })
      }
    }
  }

  if (!isExpanded) {
    return (
      <div className={styles.quickAddCollapsed}>
        <button
          type="button"
          className={styles.quickAddTrigger}
          data-quick-add-day={dayDate}
          onClick={() => {
            setQuery('')
            setActiveIndex(0)
            onExpandChange(true)
          }}
        >
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          <span>Add place to Day {dayNumber}</span>
          <kbd className={styles.kbdHint}>A</kbd>
        </button>
      </div>
    )
  }

  return (
    <div className={styles.quickAddBox} data-quick-add-open={dayDate}>
      <div className={styles.quickAddInputRow}>
        <Search size={16} strokeWidth={1.75} className={styles.quickAddSearchIcon} aria-hidden="true" />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-label={`Search or create a place for Day ${dayNumber}`}
          placeholder={`Search places or type custom name + Enter…`}
          className={styles.quickAddInput}
          value={query}
          disabled={isCreating}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          className={styles.quickAddCloseBtn}
          aria-label={`Close Day ${dayNumber} quick add`}
          onClick={closeQuickAdd}
        >
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <ul id={listboxId} role="listbox" aria-label={`Day ${dayNumber} place suggestions`} className={styles.quickAddList}>
        {suggestions.length === 0 ? (
          <li className={styles.quickAddEmpty}>
            Type any place name and press Enter to create a custom stop.
          </li>
        ) : (
          suggestions.map((entry, idx) => {
            const isActive = idx === safeIndex
            if (entry.kind === 'create_custom') {
              return (
                <li
                  key={`create-${entry.name}`}
                  role="option"
                  aria-selected={isActive}
                  className={isActive ? `${styles.quickAddOption} ${styles.quickAddOptionActive}` : styles.quickAddOption}
                >
                  <button
                    type="button"
                    className={styles.quickAddOptionMain}
                    disabled={isCreating}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => void activateEntry(entry)}
                  >
                    <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span className={styles.quickAddOptionText}>
                      <span className={styles.quickAddOptionTitle}>
                        Create & add &ldquo;{entry.name}&rdquo;
                      </span>
                      <span className={styles.quickAddOptionMeta}>
                        Custom place · 60 min default · Enter
                      </span>
                    </span>
                  </button>
                  <Button
                    variant="text"
                    size="small"
                    icon={SlidersHorizontal}
                    onClick={() => onOpenCustomDetails(entry.name, dayDate)}
                  >
                    Details
                  </Button>
                </li>
              )
            }

            const { attraction, plannedDay } = entry
            return (
              <li
                key={`${attraction.is_custom ? 'cp' : 'cat'}-${attraction.attraction_id}`}
                role="option"
                aria-selected={isActive}
                className={isActive ? `${styles.quickAddOption} ${styles.quickAddOptionActive}` : styles.quickAddOption}
              >
                <button
                  type="button"
                  className={styles.quickAddOptionMain}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => void activateEntry(entry)}
                >
                  <MapPinPlus size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.quickAddOptionText}>
                    <span className={styles.quickAddOptionTitle}>{attraction.name}</span>
                    <span className={styles.quickAddOptionMeta}>
                      {ATTRACTION_TYPE_LABELS[attraction.type]} · {attraction.visit_duration_min} min
                    </span>
                  </span>
                  <span className={styles.quickAddOptionBadges}>
                    {attraction.is_custom && <Badge tone="accent">Custom</Badge>}
                    {plannedDay !== null && <Badge tone="neutral">In Day {plannedDay}</Badge>}
                  </span>
                </button>
              </li>
            )
          })
        )}
      </ul>

      <div className={styles.quickAddFooter}>
        <span className={styles.quickAddHint}>Enter to add · Shift+Enter for custom details · Esc to close</span>
        <Button
          variant="text"
          size="small"
          icon={Plus}
          onClick={() => onOpenCustomDetails(trimmed, dayDate)}
        >
          New custom place…
        </Button>
      </div>
    </div>
  )
}
