import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, Check, ChevronRight, MapPin, Search, X } from 'lucide-react'
import {
  MALAYSIA_REGIONS,
  QUICK_DESTINATIONS,
  findDestination,
  findRegion,
  searchDestinations,
} from '../../lib/malaysiaDestinations'
import styles from './DestinationPicker.module.css'

export type DestinationPickerView = 'compact' | 'browse'

interface DestinationPickerProps {
  /** The chosen standard name, or null. Only changes through onSelect / onClear. */
  value: string | null
  /** A destination was chosen (click, or Enter on the highlighted option). */
  onSelect: (name: string) => void
  /** The user removed the chosen destination. Clearing the search text does not call it. */
  onClear?: () => void
  /** Esc with no search text: the user backed out without choosing. */
  onCancel?: () => void
  /** Start on the quick choices ("compact") or on all states ("browse"). */
  view?: DestinationPickerView
  /** Visible label of the search field. */
  label?: string
  autoFocus?: boolean
}

/** One row of the list: choose a destination, or open a state's places. */
type PickerOption =
  | { kind: 'select'; name: string; detail: string | null }
  | { kind: 'open'; region: string; count: number }

/**
 * Search and pick a Malaysian destination (design pages desk 5–6).
 *
 * Typing filters the catalogue; it never changes the value. A destination is
 * only chosen by clicking an option or pressing Enter on the highlighted one.
 * Before typing, it shows four quick choices and "Browse all destinations":
 * the 16 states and federal territories in two columns, each opening its own
 * list where the first option is the state itself. Nothing outside Malaysia's
 * list is ever suggested.
 *
 * Keys: ↑/↓ move, Enter chooses (not while an input method is composing),
 * Esc clears the search first, then closes a state, then cancels.
 */
export function DestinationPicker({
  value,
  onSelect,
  onClear,
  onCancel,
  view = 'compact',
  label = 'Search Malaysian destinations',
  autoFocus,
}: DestinationPickerProps) {
  const id = useId()
  const listId = `${id}-list`
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [browsing, setBrowsing] = useState(view === 'browse')
  const [openRegion, setOpenRegion] = useState<string | null>(null)
  const [highlight, setHighlight] = useState(0)

  const hasQuery = query.trim() !== ''

  const options = useMemo<PickerOption[]>(() => {
    if (hasQuery) {
      return searchDestinations(query).map(({ destination, matchedAlias }) => ({
        kind: 'select',
        name: destination.name,
        detail: matchedAlias
          ? `Also called ${matchedAlias}`
          : destination.isRegion
            ? 'State or federal territory'
            : destination.region,
      }))
    }
    if (openRegion) {
      const region = findRegion(openRegion)
      if (!region) return []
      return [
        { kind: 'select', name: region.destination.name, detail: `All of ${region.destination.name}` },
        ...region.places.map((place): PickerOption => ({ kind: 'select', name: place.name, detail: null })),
      ]
    }
    if (browsing) {
      return MALAYSIA_REGIONS.map((region) => ({
        kind: 'open',
        region: region.destination.name,
        count: region.places.length,
      }))
    }
    return QUICK_DESTINATIONS.map((name) => ({
      kind: 'select',
      name,
      detail: findDestination(name)?.region === name ? 'State' : (findDestination(name)?.region ?? null),
    }))
  }, [hasQuery, query, openRegion, browsing])

  const active = Math.min(highlight, Math.max(options.length - 1, 0))
  const optionId = (index: number) => `${id}-option-${index}`

  function focusInput() {
    inputRef.current?.focus()
  }

  function changeQuery(next: string) {
    setQuery(next)
    setHighlight(0)
  }

  function choose(option: PickerOption) {
    if (option.kind === 'open') {
      setOpenRegion(option.region)
      setHighlight(0)
      focusInput()
      return
    }
    // Collapse back to the start once a destination is chosen.
    setQuery('')
    setOpenRegion(null)
    setBrowsing(view === 'browse')
    setHighlight(0)
    onSelect(option.name)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Keys pressed while an input method composes text belong to the composition.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault()
      setHighlight((active + 1) % options.length)
    } else if (event.key === 'ArrowUp' && options.length > 0) {
      event.preventDefault()
      setHighlight((active - 1 + options.length) % options.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const option = options[active]
      if (option) choose(option)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (hasQuery) {
        changeQuery('')
      } else if (openRegion) {
        setOpenRegion(null)
        setHighlight(0)
      } else {
        onCancel?.()
      }
    }
  }

  const title = openRegion ? openRegion : browsing ? 'All destinations' : 'Popular in Malaysia'

  return (
    <div className={styles.picker}>
      {value && (
        <div className={styles.selected}>
          <MapPin size={20} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.selectedText}>
            <span className={styles.selectedLabel}>Destination</span>
            <span className={styles.selectedName}>{value}</span>
          </span>
          {onClear && (
            <button type="button" className={styles.textButton} onClick={onClear}>
              Clear selection
            </button>
          )}
        </div>
      )}

      <div className={styles.search}>
        <Search size={20} strokeWidth={1.75} aria-hidden="true" className={styles.searchIcon} />
        <label htmlFor={`${id}-input`} className={styles.visuallyHidden}>
          {label}
        </label>
        <input
          ref={inputRef}
          id={`${id}-input`}
          className={styles.input}
          type="text"
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={options.length > 0 ? optionId(active) : undefined}
          placeholder="Search a city, island or state"
          autoComplete="off"
          spellCheck={false}
          value={query}
          autoFocus={autoFocus}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        {hasQuery && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Clear search text"
            onClick={() => {
              changeQuery('')
              focusInput()
            }}
          >
            <X size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      {!hasQuery && (
        <div className={styles.listHeader}>
          {openRegion ? (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setOpenRegion(null)
                setHighlight(0)
                focusInput()
              }}
            >
              <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
              All destinations
            </button>
          ) : (
            <h3 className={styles.listTitle} id={`${id}-title`}>
              {title}
            </h3>
          )}
          {!browsing && !openRegion && (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setBrowsing(true)
                setHighlight(0)
                focusInput()
              }}
            >
              Browse all destinations
            </button>
          )}
          {browsing && !openRegion && view === 'compact' && (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setBrowsing(false)
                setHighlight(0)
                focusInput()
              }}
            >
              Popular
            </button>
          )}
        </div>
      )}

      {options.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={hasQuery ? `Destinations matching ${query.trim()}` : title}
          className={`${styles.list} ${!hasQuery && browsing && !openRegion ? styles.grid : ''}`}
        >
          {options.map((option, index) => {
            const isSelected = option.kind === 'select' && option.name === value
            return (
              <li
                key={option.kind === 'select' ? `s-${option.name}` : `o-${option.region}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                className={`${styles.option} ${index === active ? styles.optionActive : ''}`}
                // Keep focus in the search field while clicking.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
                onMouseEnter={() => setHighlight(index)}
              >
                <span className={styles.optionText}>
                  <span className={styles.optionName}>{option.kind === 'select' ? option.name : option.region}</span>
                  {option.kind === 'select' && option.detail && (
                    <span className={styles.optionDetail}>{option.detail}</span>
                  )}
                  {option.kind === 'open' && option.count > 0 && (
                    <span className={styles.optionDetail}>
                      {option.count} {option.count === 1 ? 'place' : 'places'}
                    </span>
                  )}
                </span>
                {isSelected && <Check size={20} strokeWidth={2} aria-label="Current destination" />}
                {option.kind === 'open' && <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />}
              </li>
            )
          })}
        </ul>
      ) : (
        <div className={styles.empty} role="status">
          <p>
            No Malaysian destination matches “{query.trim()}”. TAOAS plans trips within Malaysia only.
          </p>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              changeQuery('')
              focusInput()
            }}
          >
            Clear search
          </button>
        </div>
      )}
    </div>
  )
}
