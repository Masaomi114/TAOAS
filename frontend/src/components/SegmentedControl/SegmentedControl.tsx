import { useRef, type CSSProperties, type KeyboardEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import styles from './SegmentedControl.module.css'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  /** Optional lucide-react icon shown before the label. */
  icon?: LucideIcon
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

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const lastIndex = options.length - 1
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = selectedIndex === lastIndex ? 0 : selectedIndex + 1
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = selectedIndex === 0 ? lastIndex : selectedIndex - 1
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = lastIndex
    }
    if (nextIndex !== null) {
      event.preventDefault()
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
            onClick={() => onChange(option.value)}
          >
            {Icon && <Icon size={15} strokeWidth={1.75} aria-hidden="true" />}
            <span>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}
