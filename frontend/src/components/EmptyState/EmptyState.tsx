import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import styles from './EmptyState.module.css'

interface EmptyStateProps {
  icon: LucideIcon
  title: string
  message?: string
  /** Optional button, e.g. <ButtonLink to="/trips/new">New Trip</ButtonLink>. */
  action?: ReactNode
}

/**
 * Shown when a list has nothing in it yet. Explain what will appear here and
 * offer the action that fills it.
 */
export function EmptyState({ icon: Icon, title, message, action }: EmptyStateProps) {
  return (
    <div className={styles.emptyState}>
      <span className={styles.iconCircle} aria-hidden="true">
        <Icon size={28} strokeWidth={1.5} />
      </span>
      <h2 className={styles.title}>{title}</h2>
      {message && <p className={styles.message}>{message}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  )
}
