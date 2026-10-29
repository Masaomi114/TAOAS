import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import styles from './GroupedList.module.css'

interface GroupedListProps {
  /** Small heading above the group, e.g. "Trip details". */
  header?: ReactNode
  /** Small explanatory text below the group. */
  footer?: ReactNode
  /**
   * "ul" (default) for lists of GroupedListRow.
   * "div" when the group holds form fields (TextField, DateField, ...).
   */
  as?: 'ul' | 'div'
  children: ReactNode
}

/**
 * An inset grouped list, like iOS Settings: a rounded group of rows with thin
 * separators. Use it for lists (trips, budget lines), details (a trip
 * summary) and forms. Put GroupedListRow or form fields inside.
 */
export function GroupedList({ header, footer, as = 'ul', children }: GroupedListProps) {
  const Container = as
  return (
    <section className={styles.section}>
      {header && <h2 className={styles.header}>{header}</h2>}
      <Container className={styles.group}>{children}</Container>
      {footer && <div className={styles.footer}>{footer}</div>}
    </section>
  )
}

interface GroupedListRowProps {
  /** Main text of the row. */
  title: ReactNode
  /** Second line in smaller, secondary text. */
  subtitle?: ReactNode
  /** Shown on the right, e.g. a value, a badge or <Money />. */
  value?: ReactNode
  /** Shown on the left, e.g. a lucide icon. Keep it small and quiet. */
  leading?: ReactNode
  /** Extra content under the title (reminders, notes, ...). */
  children?: ReactNode
  /** Makes the whole row a link to this route, with a chevron. */
  to?: string
  /** Show a chevron without a link (e.g. when onClick opens something). */
  chevron?: boolean
  /** Accessible name for a linked row, when the visible text is not enough. */
  ariaLabel?: string
}

/**
 * One row inside a GroupedList: title, optional subtitle, optional trailing
 * value and an optional chevron when the row navigates somewhere.
 */
export function GroupedListRow({
  title,
  subtitle,
  value,
  leading,
  children,
  to,
  chevron = false,
  ariaLabel,
}: GroupedListRowProps) {
  const content = (
    <>
      {leading && <span className={styles.leading}>{leading}</span>}
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
        {children && <span className={styles.extra}>{children}</span>}
      </span>
      {value !== undefined && value !== null && <span className={styles.value}>{value}</span>}
      {(to || chevron) && (
        <ChevronRight className={styles.chevron} size={18} strokeWidth={1.75} aria-hidden="true" />
      )}
    </>
  )

  return (
    <li className={`${styles.row} ${leading ? styles.hasLeading : ''}`}>
      {to ? (
        <Link to={to} className={`${styles.rowInner} ${styles.link}`} aria-label={ariaLabel}>
          {content}
        </Link>
      ) : (
        <div className={styles.rowInner}>{content}</div>
      )}
    </li>
  )
}
