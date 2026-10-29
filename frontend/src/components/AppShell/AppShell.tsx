import { useCallback, useMemo, useState } from 'react'
import { Outlet } from 'react-router'
import { NavBar } from './NavBar'
import { NavTitleContext, type NavTitleContextValue } from './navTitleContext'
import styles from './AppShell.module.css'

/**
 * The frame around every page: the translucent navigation bar on top and a
 * centred content column (max 1080 px) below. Routes render inside <Outlet />.
 * Pages start with a <LargeTitleHeader>.
 */
export function AppShell() {
  const [navTitle, setNavTitleState] = useState<{ title: string | null; isVisible: boolean }>({
    title: null,
    isVisible: false,
  })

  // Stable function, so LargeTitleHeader's effect does not re-run on every change.
  const setNavTitle = useCallback((title: string | null, isVisible: boolean) => {
    setNavTitleState({ title, isVisible })
  }, [])

  const navTitleValue = useMemo<NavTitleContextValue>(
    () => ({ title: navTitle.title, isVisible: navTitle.isVisible, setNavTitle }),
    [navTitle, setNavTitle],
  )

  return (
    <NavTitleContext.Provider value={navTitleValue}>
      <a href="#main" className={styles.skipLink}>
        Skip to content
      </a>
      <NavBar />
      <main id="main" className={styles.main} tabIndex={-1}>
        <Outlet />
      </main>
    </NavTitleContext.Provider>
  )
}
