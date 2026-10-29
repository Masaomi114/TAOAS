import { Spinner } from '../Spinner/Spinner'
import styles from './LoadingState.module.css'

interface LoadingStateProps {
  /**
   * rows (default): grey placeholder rows shaped like a grouped list —
   *   best when a list is loading, because the page does not jump.
   * spinner: a small spinner with a label — for anything else.
   */
  variant?: 'rows' | 'spinner'
  /** Number of placeholder rows. */
  rows?: number
  /** Read by screen readers (and shown next to the spinner). */
  label?: string
}

/** Shows that content is loading. Use it while useApi() reports isLoading. */
export function LoadingState({ variant = 'rows', rows = 3, label = 'Loading…' }: LoadingStateProps) {
  if (variant === 'spinner') {
    return (
      <div className={styles.spinnerState} role="status">
        <Spinner size={20} />
        <span>{label}</span>
      </div>
    )
  }
  return (
    <div role="status" aria-label={label}>
      <ul className={styles.skeletonGroup} aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <li key={index} className={styles.skeletonRow}>
            <span className={styles.lineLong} />
            <span className={styles.lineShort} />
          </li>
        ))}
      </ul>
    </div>
  )
}
