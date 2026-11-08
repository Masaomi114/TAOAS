import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Database } from 'lucide-react'
import { Link } from 'react-router'
import { apiGet, type UserRead } from '../../api/client'
import { useApi } from '../../api/useApi'
import { APP_DISPLAY_NAME } from '../../lib/version'
import { ThemeSwitcher } from '../../theme/ThemeSwitcher'
import styles from './AccountMenu.module.css'

/** "Test User" → "TU" */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

/**
 * The account button on the right of the navigation bar. It shows the
 * current user (from GET /api/users/me) and opens a small panel with the
 * user's details, a link to the Data Sources settings, the
 * System / Light / Dark switch and the app version ("TAOAS v0.1.0 EA").
 */
export function AccountMenu() {
  const [isOpen, setIsOpen] = useState(false)
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const { data: user, error, isLoading } = useApi('current-user', () => apiGet<UserRead>('/api/users/me'))

  // Close the panel with Escape or by clicking anywhere outside it.
  useEffect(() => {
    if (!isOpen) {
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
        buttonRef.current?.focus()
      }
    }
    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [isOpen])

  const displayName = user?.name ?? (isLoading ? 'Loading…' : 'Not signed in')

  return (
    <div className={styles.container} ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-expanded={isOpen}
        aria-controls={panelId}
        aria-haspopup="dialog"
        onClick={() => setIsOpen((open) => !open)}
      >
        <span className={styles.avatar} aria-hidden="true">
          {user ? initialsOf(user.name) : ''}
        </span>
        <span className={styles.name}>{displayName}</span>
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" className={styles.chevron} />
        <span className="visually-hidden">, account and appearance</span>
      </button>

      {isOpen && (
        <div id={panelId} role="dialog" aria-label="Account and appearance" className={styles.panel}>
          <div className={styles.userInfo}>
            <span className={`${styles.avatar} ${styles.avatarLarge}`} aria-hidden="true">
              {user ? initialsOf(user.name) : ''}
            </span>
            <div className={styles.userText}>
              <p className={styles.userName}>{displayName}</p>
              {user && <p className={styles.userEmail}>{user.email}</p>}
              {error && <p className={styles.userEmail}>{error.message}</p>}
            </div>
          </div>
          <div className={styles.linkSection}>
            <Link to="/settings/data-sources" className={styles.menuLink} onClick={() => setIsOpen(false)}>
              <Database size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>Data Sources</span>
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className={styles.menuLinkChevron} />
            </Link>
          </div>
          <div className={styles.section}>
            <p className={styles.sectionLabel}>Appearance</p>
            <ThemeSwitcher fullWidth />
          </div>
          <p className={styles.versionNote}>{APP_DISPLAY_NAME}</p>
        </div>
      )}
    </div>
  )
}
