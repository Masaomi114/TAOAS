import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Link } from 'react-router'
import { useNavTitle } from '../AppShell/navTitleContext'
import styles from './LargeTitleHeader.module.css'

interface LargeTitleHeaderProps {
  /** The page title, e.g. "My Trips". Becomes the page's <h1>. */
  title: string
  /** A short line under the title, e.g. the trip dates. */
  subtitle?: ReactNode
  /** Buttons on the right, e.g. a primary "New Trip" button. */
  actions?: ReactNode
  /** A small back link above the title. */
  back?: { to: string; label: string }
}

/**
 * The big bold title at the top of a page (iOS "large title").
 * When it scrolls under the navigation bar, the same title fades in, small,
 * in the middle of the bar. Use exactly one per page, as its first element.
 */
export function LargeTitleHeader({ title, subtitle, actions, back }: LargeTitleHeaderProps) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  const { setNavTitle } = useNavTitle()

  useEffect(() => {
    const element = titleRef.current
    // Old browsers and the test environment have no IntersectionObserver.
    if (!element || typeof IntersectionObserver === 'undefined') {
      return
    }
    // The bar is 52 px tall: watch when the title passes underneath it.
    const observer = new IntersectionObserver(
      ([entry]) => setNavTitle(title, !entry.isIntersecting && entry.boundingClientRect.top < 52),
      { rootMargin: '-52px 0px 0px 0px', threshold: 0 },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      setNavTitle(null, false)
    }
  }, [title, setNavTitle])

  useEffect(() => {
    document.title = `${title} · TAOAS`
    // Leaving the page must not leave its title on the next one.
    return () => {
      document.title = 'TAOAS'
    }
  }, [title])

  return (
    <header className={styles.header}>
      {back && (
        <Link to={back.to} className={styles.back}>
          <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
          <span>{back.label}</span>
        </Link>
      )}
      <div className={styles.row}>
        <div className={styles.text}>
          <h1 ref={titleRef} className={styles.title}>
            {title}
          </h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </header>
  )
}
