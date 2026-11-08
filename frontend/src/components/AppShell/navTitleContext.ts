import { createContext, useContext } from 'react'

/** Lets the large page title appear small in the navigation bar on scroll. */
export interface NavTitleContextValue {
  /** The page title to show in the bar, or null for none. */
  title: string | null
  /** True once the large title has scrolled under the bar. */
  isVisible: boolean
  setNavTitle: (title: string | null, isVisible: boolean) => void
}

export const NavTitleContext = createContext<NavTitleContextValue>({
  title: null,
  isVisible: false,
  setNavTitle: () => {},
})

/** Used by NavBar and LargeTitleHeader. Pages do not need it. */
export function useNavTitle(): NavTitleContextValue {
  return useContext(NavTitleContext)
}
