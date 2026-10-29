import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext, type ThemeContextValue } from './ThemeContext'
import {
  applyTheme,
  readStoredPreference,
  resolveTheme,
  saveStoredPreference,
  systemPrefersDark,
  type ThemePreference,
} from './themePreference'

interface ThemeProviderProps {
  children: ReactNode
}

/**
 * Keeps the theme preference for the whole app.
 *
 * Wrap the app in this once (see main.tsx). It reads the saved preference,
 * sets data-theme on <html>, updates <meta name="theme-color">, and follows
 * the operating system live while the preference is "system".
 */
export function ThemeProvider({ children }: ThemeProviderProps) {
  const [preference, setPreferenceState] = useState<ThemePreference>(readStoredPreference)
  const [systemIsDark, setSystemIsDark] = useState<boolean>(systemPrefersDark)

  // Listen for the operating system switching between light and dark.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => setSystemIsDark(event.matches)
    query.addEventListener('change', handleChange)
    return () => query.removeEventListener('change', handleChange)
  }, [])

  // Show the theme whenever the preference or the OS setting changes.
  useEffect(() => {
    applyTheme(preference)
  }, [preference, systemIsDark])

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedTheme: resolveTheme(preference, systemIsDark),
      setPreference: (next: ThemePreference) => {
        setPreferenceState(next)
        saveStoredPreference(next)
      },
    }),
    [preference, systemIsDark],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
