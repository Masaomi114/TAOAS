import { Compass } from 'lucide-react'
import { Link, NavLink } from 'react-router'
import { AccountMenu } from './AccountMenu'
import { useNavTitle } from './navTitleContext'
import styles from './NavBar.module.css'

/**
 * The sticky, translucent bar at the top of every page: app name, links to
 * My Trips and the Destination assistant, the page title (once the large
 * title scrolls away) and the account menu with the theme switcher.
 * Rendered by AppShell.
 */
export function NavBar() {
  const { title, isVisible } = useNavTitle()
  return (
    <header className={styles.navBar}>
      <nav className={styles.inner} aria-label="Main">
        <div className={styles.leading}>
          <Link to="/trips" className={styles.brand} aria-label="TAOAS home">
            <Compass size={20} strokeWidth={1.75} aria-hidden="true" className={styles.brandIcon} />
            <span>TAOAS</span>
          </Link>
          <NavLink
            to="/trips"
            end
            className={({ isActive }) => `${styles.navLink} ${isActive ? styles.navLinkActive : ''}`}
          >
            My Trips
          </NavLink>
          <NavLink
            to="/destination"
            className={({ isActive }) => `${styles.navLink} ${isActive ? styles.navLinkActive : ''}`}
          >
            Destination
          </NavLink>
        </div>
        <div className={`${styles.title} ${title && isVisible ? styles.titleVisible : ''}`} aria-hidden="true">
          {title}
        </div>
        <div className={styles.trailing}>
          <AccountMenu />
        </div>
      </nav>
    </header>
  )
}
