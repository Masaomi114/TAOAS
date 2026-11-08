import type { ReactNode } from 'react'
import { CircleDashed } from 'lucide-react'
import styles from './UnavailableValue.module.css'

/** The status values the backend sends next to a value (AGENTS.md rule 5). */
export type DataStatus = 'available' | 'unavailable' | 'not_applicable'

interface UnavailableValueProps<T> {
  /** The value from the API. null or undefined counts as unavailable. */
  value: T | null | undefined
  /** The sibling "<field>_status" from the API, when there is one. */
  status?: DataStatus | string
  /** How to show the value when it is available. Defaults to plain text. */
  format?: (value: T) => ReactNode
  /** Optional explanation shown as a tooltip, e.g. "No hotel data yet". */
  reason?: string
}

/**
 * Shows a value, or a neutral "Unavailable" when the value is missing.
 *
 * ALWAYS use this for data that may be missing (AGENTS.md rule 5): weather,
 * scores, travel times, opening hours... Missing data is never shown in red
 * or green, because it is neither good nor bad — just unknown.
 *
 * Example:
 *   <UnavailableValue value={factor.normalized_score} status={factor.status} format={formatPercent} />
 */
export function UnavailableValue<T>({ value, status, format, reason }: UnavailableValueProps<T>) {
  const isUnavailable = value === null || value === undefined || status === 'unavailable'
  if (isUnavailable) {
    return (
      <span className={styles.unavailable} title={reason ?? 'No data available'}>
        <CircleDashed size={13} strokeWidth={1.75} aria-hidden="true" className={styles.icon} />
        <span>Unavailable</span>
      </span>
    )
  }
  return <>{format ? format(value) : String(value)}</>
}
