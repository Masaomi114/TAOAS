import type { ReactNode } from 'react'
import styles from './Card.module.css'

interface CardProps {
  /** Optional heading inside the card. */
  title?: ReactNode
  /** Optional element on the right of the heading (a badge, a button). */
  accessory?: ReactNode
  children: ReactNode
  /** "large" uses the 16 px radius and more padding; "regular" uses 12 px. */
  size?: 'regular' | 'large'
  /** "warning" colours the title; use it only for problems the user should act on (e.g. conflicts). */
  tone?: 'default' | 'warning'
}

/**
 * A rounded surface for content that is not a list: a score, a summary, a
 * short explanation. For rows of data use GroupedList instead.
 * Cards have no shadow; in dark mode they are a lighter surface.
 */
export function Card({ title, accessory, children, size = 'large', tone = 'default' }: CardProps) {
  return (
    <section className={[styles.card, styles[size], styles[tone]].join(' ')}>
      {(title || accessory) && (
        <div className={styles.heading}>
          {title && <h3 className={styles.title}>{title}</h3>}
          {accessory}
        </div>
      )}
      {children}
    </section>
  )
}
