import { createContext, useContext, useEffect } from 'react'

/**
 * Lets a page ask AppShell for the wide desktop layout.
 *
 * By default AppShell keeps a readable column (about 1080 px) so pages that
 * have not moved to the MD3 desktop layout still look the same. A page that
 * is designed for the full desktop width (the assistant home, a trip with its
 * side rail) calls useWideLayout() once; AppShell then uses the wide
 * container (up to 1680 px, 32 px margins) while that page is shown.
 */
export interface ShellLayoutContextValue {
  /** Called with +1 when a wide page appears and -1 when it goes away. */
  changeWideRequests: (change: 1 | -1) => void
}

export const ShellLayoutContext = createContext<ShellLayoutContextValue | null>(null)

/** Use the wide desktop container while the calling component is on screen. */
export function useWideLayout(): void {
  const context = useContext(ShellLayoutContext)
  useEffect(() => {
    // Outside AppShell (e.g. in a component test) there is nothing to widen.
    if (!context) return
    context.changeWideRequests(1)
    return () => context.changeWideRequests(-1)
  }, [context])
}
