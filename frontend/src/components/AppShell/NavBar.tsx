import { Compass, Luggage, UsersRound, type LucideIcon } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router'
import { useCurrentUser } from '../RequireAuth/currentUser'
import { AccountMenu } from './AccountMenu'
import { useNavTitle } from './navTitleContext'
import styles from './NavBar.module.css'

interface Destination {
  to: string
  label: string
  icon: LucideIcon
}

/**
 * The top-level places. "My trips" stays selected inside a trip
 * (/trips/7/budget), so NavLink is used without `end`.
 */
const DESTINATIONS: Destination[] = [
  { to: '/destination', label: 'Travel assistant', icon: Compass },
  { to: '/trips', label: 'My trips', icon: Luggage },
  { to: '/moments', label: 'Travel Moments', icon: UsersRound },
]

/**
 * The MD3 top app bar on every page: the TAOAS brand (goes to the travel
 * assistant), the top-level destinations, the page title once the large
 * title scrolls away, and the account menu with the theme switcher.
 * Rendered by AppShell.
 */
export function NavBar() {
  const user = useCurrentUser()
  const location = useLocation()
  const { title, isVisible } = useNavTitle()
  const currentPath = `${location.pathname}${location.search}`
  const nextTarget =
    currentPath && currentPath !== '/' && currentPath !== '/login' && currentPath !== '/register'
      ? currentPath
      : '/moments'
  const signInTo = `/login?next=${encodeURIComponent(nextTarget)}`
  return (
    <header className={styles.navBar}>
      <nav className={styles.inner} aria-label="Main">
        <div className={styles.leading}>
          <Link to="/destination" className={styles.brand} aria-label="TAOAS home">
            <Compass size={28} strokeWidth={2} aria-hidden="true" className={styles.brandIcon} />
            <span>TAOAS</span>
          </Link>
          <ul className={styles.destinations}>
            {DESTINATIONS.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  aria-label={label}
                  className={({ isActive }) => `${styles.navItem} ${isActive ? styles.navItemActive : ''}`}
                >
                  <span className={styles.navPill}>
                    <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                    <span className={styles.navLabel}>{label}</span>
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
        <div className={`${styles.title} ${title && isVisible ? styles.titleVisible : ''}`} aria-hidden="true">
          {title}
        </div>
        <div className={styles.trailing}>
          {user ? <AccountMenu /> : <Link className={styles.signIn} to={signInTo}>Sign in</Link>}
        </div>
      </nav>
    </header>
  )
}
