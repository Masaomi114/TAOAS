import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import styles from './Field.module.css'

export interface FieldShellProps {
  /** The input's id; the label, hint and error are linked to it. */
  id: string
  label: string
  /** Short help text under the input. */
  hint?: string
  /** Error message(s) under the input, e.g. from a 422 response. */
  error?: string | string[]
  /** The input element itself. */
  children: ReactNode
}

/**
 * Shared layout of every form field: label on top, the input, then hint and
 * error text. Used by TextField, TextArea, DateField and NumberField — use
 * those, not this, in pages. Fields are meant to sit inside
 * <GroupedList as="div">.
 */
export function FieldShell({ id, label, hint, error, children }: FieldShellProps) {
  const errors = Array.isArray(error) ? error : error ? [error] : []
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {errors.length > 0 && (
        <div id={`${id}-error`} className={styles.error}>
          <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" className={styles.errorIcon} />
          <span>{errors.join(' ')}</span>
        </div>
      )}
    </div>
  )
}
