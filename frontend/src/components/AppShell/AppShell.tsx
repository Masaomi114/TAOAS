import { useCallback, useMemo, useState } from 'react'
import { Outlet } from 'react-router'
import { NavBar } from './NavBar'
import { NavTitleContext, type NavTitleContextValue } from './navTitleContext'
import { ShellLayoutContext, type ShellLayoutContextValue } from './shellLayout'
import styles from './AppShell.module.css'

/**
 * The frame around every page: the MD3 top app bar and the content area
 * below it. Routes render inside <Outlet />.
 *
 * The content area is a readable column by default. Pages built for the
 * desktop layout call useWideLayout() to get the wide container instead.
 */
export function AppShell() {
  const [navTitle, setNavTitleState] = useState<{ title: string | null; isVisible: boolean }>({
    title: null,
    isVisible: false,
  })
  // How many pages on screen asked for the wide layout (normally 0 or 1).
  const [wideRequests, setWideRequests] = useState(0)

  // Stable function, so LargeTitleHeader's effect does not re-run on every change.
  const setNavTitle = useCallback((title: string | null, isVisible: boolean) => {
    setNavTitleState({ title, isVisible })
  }, [])

  const navTitleValue = useMemo<NavTitleContextValue>(
    () => ({ title: navTitle.title, isVisible: navTitle.isVisible, setNavTitle }),
    [navTitle, setNavTitle],
  )

  const shellLayoutValue = useMemo<ShellLayoutContextValue>(
    () => ({ changeWideRequests: (change) => setWideRequests((count) => Math.max(0, count + change)) }),
    [],
  )

  const isWide = wideRequests > 0

  return (
    <ShellLayoutContext.Provider value={shellLayoutValue}>
      <NavTitleContext.Provider value={navTitleValue}>
        <a href="#main" className={styles.skipLink}>
          Skip to content
        </a>
        <NavBar />
        <main
          id="main"
          className={`${styles.main} ${isWide ? styles.wide : ''}`}
          data-layout={isWide ? 'wide' : 'readable'}
          tabIndex={-1}
        >
          <Outlet />
        </main>
      </NavTitleContext.Provider>
    </ShellLayoutContext.Provider>
  )
}
