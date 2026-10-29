import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import styles from './Badge.module.css'

export type BadgeTone = 'neutral' | 'accent' | 'warning'

interface BadgeProps {
  /**
   * neutral: plain grey (most badges).
   * accent: draws attention, e.g. "High" priority. Use rarely.
   * warning: soft orange, for estimates and warnings.
   */
  tone?: BadgeTone
  icon?: LucideIcon
  /** Extra text shown as a tooltip and read by screen readers. */
  title?: string
  children: ReactNode
}

/** A small pill for a short status word, e.g. "High", "Shared", "Locked". */
export function Badge({ tone = 'neutral', icon: Icon, title, children }: BadgeProps) {
  return (
    <span className={`${styles.badge} ${styles[tone]}`} title={title}>
      {Icon && <Icon size={12} strokeWidth={2} aria-hidden="true" />}
      {children}
      {title && <span className="visually-hidden">: {title}</span>}
    </span>
  )
}
