/**
 * Helpers for the light / dark theme preference.
 *
 * The preference is "system" (follow the operating system), "light" or
 * "dark". It is saved in localStorage under STORAGE_KEY. localStorage can
 * throw (private browsing, blocked storage), so every access is wrapped in
 * try/catch and falls back to "system".
 *
 * index.html contains a tiny copy of readStoredPreference() that runs before
 * React loads, so the page never flashes in the wrong theme. Keep them in sync.
 */

export type ThemePreference = 'system' | 'light' | 'dark'

/** The theme actually shown on screen. */
export type ResolvedTheme = 'light' | 'dark'

export const STORAGE_KEY = 'taoas-theme'

export const THEME_PREFERENCES: ThemePreference[] = ['system', 'light', 'dark']

/** Return true if the value is one of the three allowed preferences. */
export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

/** Read the saved preference, or "system" if nothing valid is saved. */
export function readStoredPreference(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    return isThemePreference(saved) ? saved : 'system'
  } catch {
    return 'system'
  }
}

/** Save the preference. Failing to save is not an error for the user. */
export function saveStoredPreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // Storage is blocked; the choice simply lasts until the page reloads.
  }
}

/** Return true when the operating system is currently in dark mode. */
export function systemPrefersDark(): boolean {
  if (typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** Work out which theme is shown for a preference. */
export function resolveTheme(preference: ThemePreference, systemIsDark: boolean): ResolvedTheme {
  if (preference === 'system') {
    return systemIsDark ? 'dark' : 'light'
  }
  return preference
}

/**
 * Put the preference on <html data-theme="..."> (tokens.css reads it) and
 * update <meta name="theme-color"> so the browser's own UI matches.
 */
export function applyTheme(preference: ThemePreference): void {
  const root = document.documentElement
  root.dataset.theme = preference

  // Read the colour from the tokens instead of hard-coding it here.
  const navColor = getComputedStyle(root).getPropertyValue('--color-nav-solid').trim()
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta && navColor) {
    meta.setAttribute('content', navColor)
  }
}
