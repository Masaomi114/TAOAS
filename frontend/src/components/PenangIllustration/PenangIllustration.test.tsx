import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../theme/ThemeProvider'
import { STORAGE_KEY } from '../../theme/themePreference'
import { PenangIllustration } from './PenangIllustration'

afterEach(() => {
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
})

function renderWithPreference(preference: 'light' | 'dark') {
  window.localStorage.setItem(STORAGE_KEY, preference)
  return render(
    <ThemeProvider>
      <PenangIllustration className="hero" />
    </ThemeProvider>,
  )
}

describe('PenangIllustration', () => {
  it('is decorative, so screen readers skip it', () => {
    const { container } = renderWithPreference('light')
    const image = container.querySelector('img')
    expect(image).toHaveAttribute('alt', '')
    expect(image).toHaveClass('hero')
  })

  it('shows the light artwork in the light theme', () => {
    const { container } = renderWithPreference('light')
    const image = container.querySelector('img')
    expect(image).toHaveAttribute('data-theme-variant', 'light')
    expect(image?.getAttribute('src')).toMatch(/penang-light/)
  })

  it('shows the dark artwork in the dark theme', () => {
    const { container } = renderWithPreference('dark')
    const image = container.querySelector('img')
    expect(image).toHaveAttribute('data-theme-variant', 'dark')
    expect(image?.getAttribute('src')).toMatch(/penang-dark/)
  })
})
