import { CircleAlert, RotateCw } from 'lucide-react'
import { Button } from '../Button/Button'
import styles from './ErrorState.module.css'

interface ErrorStateProps {
  title?: string
  /** What went wrong, in plain words. ApiError messages are written for this. */
  message: string
  /** Shows a "Try Again" button when given. */
  onRetry?: () => void
}

/**
 * Shown in place of content that failed to load. Calm, not alarming:
 * say what happened and offer a way forward.
 */
export function ErrorState({ title = 'Something went wrong', message, onRetry }: ErrorStateProps) {
  return (
    <div className={styles.errorState} role="alert">
      <CircleAlert size={28} strokeWidth={1.75} aria-hidden="true" className={styles.icon} />
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.message}>{message}</p>
      {onRetry && (
        <Button variant="secondary" size="small" icon={RotateCw} onClick={onRetry}>
          Try Again
        </Button>
      )}
    </div>
  )
}
