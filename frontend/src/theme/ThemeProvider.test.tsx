import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from './ThemeProvider'
import { ThemeSwitcher } from './ThemeSwitcher'
import { STORAGE_KEY } from './themePreference'
import { useTheme } from './useTheme'

/** Prints the current theme so the tests can read it. */
function ThemeReadout() {
  const { preference, resolvedTheme } = useTheme()
  return (
    <p>
      preference:{preference} resolved:{resolvedTheme}
    </p>
  )
}

function renderWithTheme() {
  return render(
    <ThemeProvider>
      <ThemeReadout />
      <ThemeSwitcher />
    </ThemeProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
})

describe('ThemeProvider', () => {
  it('defaults to "system" when nothing is saved', () => {
    renderWithTheme()
    expect(screen.getByText(/preference:system/)).toBeInTheDocument()
    expect(document.documentElement.dataset.theme).toBe('system')
  })

  it('uses a saved preference', () => {
    window.localStorage.setItem(STORAGE_KEY, 'dark')
    renderWithTheme()
    expect(screen.getByText('preference:dark resolved:dark')).toBeInTheDocument()
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('ignores an invalid saved value', () => {
    window.localStorage.setItem(STORAGE_KEY, 'purple')
    renderWithTheme()
    expect(screen.getByText(/preference:system/)).toBeInTheDocument()
  })

  it('saves the choice and sets data-theme on <html>', async () => {
    renderWithTheme()
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(screen.getByText('preference:dark resolved:dark')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: 'Light' }))
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('still works when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    renderWithTheme()
    expect(screen.getByText(/preference:system/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('follows the operating system while the preference is "system"', () => {
    const listeners: ((event: MediaQueryListEvent) => void)[] = []
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) =>
            listeners.push(listener),
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    )
    renderWithTheme()
    expect(screen.getByText('preference:system resolved:dark')).toBeInTheDocument()
  })
})
