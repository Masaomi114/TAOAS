import { Monitor, Moon, Sun } from 'lucide-react'
import { SegmentedControl, type SegmentedOption } from '../components/SegmentedControl/SegmentedControl'
import type { ThemePreference } from './themePreference'
import { useTheme } from './useTheme'

const THEME_OPTIONS: SegmentedOption<ThemePreference>[] = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
]

/**
 * System / Light / Dark switch. Used in the account menu and on /design.
 * The choice is saved and survives a page reload.
 */
export function ThemeSwitcher({ fullWidth = false }: { fullWidth?: boolean }) {
  const { preference, setPreference } = useTheme()
  return (
    <SegmentedControl
      ariaLabel="Appearance"
      options={THEME_OPTIONS}
      value={preference}
      onChange={setPreference}
      fullWidth={fullWidth}
    />
  )
}
