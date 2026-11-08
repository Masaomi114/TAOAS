import { createContext } from 'react'
import type { ResolvedTheme, ThemePreference } from './themePreference'

/** What useTheme() gives you. */
export interface ThemeContextValue {
  /** The user's choice: "system", "light" or "dark". */
  preference: ThemePreference
  /** The theme actually on screen right now: "light" or "dark". */
  resolvedTheme: ResolvedTheme
  /** Change and save the preference. */
  setPreference: (preference: ThemePreference) => void
}

/** Filled in by <ThemeProvider>. Use the useTheme() hook to read it. */
export const ThemeContext = createContext<ThemeContextValue | null>(null)
