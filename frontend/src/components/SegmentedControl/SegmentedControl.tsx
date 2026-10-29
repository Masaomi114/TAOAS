import { useRef, type CSSProperties, type KeyboardEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import styles from './SegmentedControl.module.css'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  /** Optional lucide-react icon shown before the label. */
  icon?: LucideIcon
  /** Shown but cannot be selected, e.g. a feature that is "Coming soon". */
  disabled?: boolean
  /** Extra words for screen readers and the tooltip, e.g. "Coming soon". */
  description?: string
}

interface SegmentedControlProps<T extends string> {
  /** The choices, shown left to right. Two to five work best. */
  options: SegmentedOption<T>[]
  /** The value that is currently selected. */
  value: T
  /** Called with the new value when the user picks another segment. */
  // NoInfer: work out T from `options` and `value` only, so passing a useState setter works.
  onChange: (value: NoInfer<T>) => void
  /** Describes the whole control for screen readers, e.g. "Appearance". */
  ariaLabel: string
  /** Stretch to the full width of the parent. */
  fullWidth?: boolean
}

/**
 * A row of mutually exclusive choices with a sliding "thumb" (iOS style).
 *
 * Use it to switch between a few views or settings, for example the module
 * tabs on the trip page or the theme switch. For a long list of choices use
 * a list instead.
 *
 * Keyboard: Tab moves into the control, the arrow keys (and Home / End) move
 * the selection. Screen readers announce it as a radio group.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  fullWidth = false,
}: SegmentedControlProps<T>) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )

  /** Select the option at `index` and move keyboard focus to it. */
  function selectIndex(index: number) {
    const option = options[index]
    onChange(option.value)
    buttonRefs.current[index]?.focus()
  }

  /**
   * The next option that is not disabled, moving `step` (+1 or -1) from
   * `fromIndex` and wrapping around. Returns null when every other option is disabled.
   */
  function nextEnabledIndex(fromIndex: number, step: number): number | null {
    for (let count = 1; count <= options.length; count += 1) {
      const index = (fromIndex + step * count + options.length) % options.length
      if (!options[index].disabled) {
        return index === selectedIndex ? null : index
      }
    }
    return null
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let nextIndex: number | null = null
    let isNavigationKey = true
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = nextEnabledIndex(selectedIndex, 1)
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = nextEnabledIndex(selectedIndex, -1)
    } else if (event.key === 'Home') {
      // The first enabled option: search forward from "just before" the start.
      nextIndex = nextEnabledIndex(-1, 1)
    } else if (event.key === 'End') {
      nextIndex = nextEnabledIndex(options.length, -1)
    } else {
      isNavigationKey = false
    }
    if (isNavigationKey) {
      event.preventDefault()
    }
    if (nextIndex !== null) {
      selectIndex(nextIndex)
    }
  }

  // The thumb's size and position are worked out in CSS from these two numbers.
  const thumbPosition = {
    '--segment-count': options.length,
    '--segment-index': selectedIndex,
  } as CSSProperties

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`${styles.control} ${fullWidth ? styles.fullWidth : ''}`}
      style={thumbPosition}
      onKeyDown={handleKeyDown}
    >
      <span className={styles.thumb} aria-hidden="true" />
      {options.map((option, index) => {
        const isSelected = index === selectedIndex
        const Icon = option.icon
        return (
          <button
            key={option.value}
            ref={(element) => {
              buttonRefs.current[index] = element
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            // Only the selected segment is in the Tab order ("roving tabindex").
            tabIndex={isSelected ? 0 : -1}
            className={`${styles.segment} ${isSelected ? styles.selected : ''}`}
            disabled={option.disabled}
            title={option.description}
            onClick={() => onChange(option.value)}
          >
            {Icon && <Icon size={15} strokeWidth={1.75} aria-hidden="true" />}
            <span>{option.label}</span>
            {option.description && <span className="visually-hidden">, {option.description}</span>}
          </button>
        )
      })}
    </div>
  )
}
