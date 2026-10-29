import { useContext } from 'react'
import { ThemeContext, type ThemeContextValue } from './ThemeContext'

/**
 * Read and change the theme from any component.
 *
 * Example:
 *   const { preference, resolvedTheme, setPreference } = useTheme()
 */
export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (value === null) {
    throw new Error('useTheme() must be used inside <ThemeProvider>.')
  }
  return value
}
