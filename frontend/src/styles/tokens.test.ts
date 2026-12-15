/**
 * tokens.css repeats the dark values twice (for "dark" and for "system" when
 * the OS is dark). This test makes sure the two copies never drift apart,
 * and that every token used in a CSS file is actually defined.
 */
import { describe, expect, it } from 'vitest'
import tokensCssWithComments from './tokens.css?raw'

// Comments are removed first: the file header mentions the selectors in prose,
// and blockAfter() must find the real rules, not the comment.
const tokensCss = tokensCssWithComments.replace(/\/\*[\s\S]*?\*\//g, '')

const cssFiles = import.meta.glob('/src/**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

/** Return the text between the "{" after `selector` and its matching "}". */
function blockAfter(css: string, selector: string, fromIndex = 0): string {
  const start = css.indexOf(selector, fromIndex)
  expect(start, `selector ${selector} not found`).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    if (css[index] === '}') depth -= 1
    if (depth === 0) return css.slice(open + 1, index)
  }
  throw new Error(`No closing brace for ${selector}`)
}

/** "--a: 1; --b: 2;" → sorted list of declarations, ignoring comments and spacing. */
function declarations(block: string): string[] {
  return block
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(';')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .sort()
}

describe('tokens.css', () => {
  it('has identical dark values for "dark" and for "system" in a dark OS', () => {
    const explicitDark = blockAfter(tokensCss, ':root[data-theme="dark"]')
    const mediaStart = tokensCss.indexOf('@media (prefers-color-scheme: dark)')
    const systemDark = blockAfter(tokensCss, ':root[data-theme="system"]', mediaStart)
    expect(declarations(systemDark)).toEqual(declarations(explicitDark))
  })

  it('defines every token that the CSS files use', () => {
    const defined = new Set(Array.from(tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/g), (match) => match[1]))
    const missing: string[] = []
    for (const [path, css] of Object.entries(cssFiles)) {
      for (const match of css.matchAll(/var\(\s*(--[a-z0-9-]+)/g)) {
        const token = match[1]
        // Custom properties set inline by components (e.g. --segment-index) are local.
        const isLocal = css.includes(`${token}:`) || token.startsWith('--segment-')
        if (!defined.has(token) && !isLocal) missing.push(`${path}: ${token}`)
      }
    }
    expect(missing).toEqual([])
  })
})

/** Read "--name: #rrggbb;" declarations from one block into a map. */
function colourMap(block: string): Map<string, string> {
  const colours = new Map<string, string>()
  for (const match of block.matchAll(/(--md-sys-color-[a-z-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) {
    colours.set(match[1], match[2].toLowerCase())
  }
  return colours
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
  const [red, green, blue] = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** WCAG contrast ratio between two colours (1 to 21). */
function contrast(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Text-on-background pairs that must reach 4.5:1 in both themes. */
const TEXT_PAIRS: [content: string, background: string][] = [
  ['on-primary', 'primary'],
  ['on-primary-container', 'primary-container'],
  ['on-secondary-container', 'secondary-container'],
  ['on-tertiary-container', 'tertiary-container'],
  ['on-error', 'error'],
  ['on-error-container', 'error-container'],
  ['on-caution-container', 'caution-container'],
  ['on-success-container', 'success-container'],
  ['on-surface', 'surface'],
  ['on-surface-variant', 'surface'],
  ['on-surface', 'surface-container'],
  ['on-surface-variant', 'surface-container-high'],
  ['inverse-on-surface', 'inverse-surface'],
  ['primary', 'surface'],
  ['caution', 'surface'],
  ['error', 'surface'],
]

describe('MD3 colour roles', () => {
  const light = colourMap(blockAfter(tokensCss, ':root {'))
  const dark = colourMap(blockAfter(tokensCss, ':root[data-theme="dark"]'))

  it('comes from the #8B5000 Tonal Spot scheme (checked against the design)', () => {
    expect(light.get('--md-sys-color-primary')).toBe('#865319')
    expect(light.get('--md-sys-color-surface')).toBe('#fff8f5')
    expect(dark.get('--md-sys-color-primary')).toBe('#fdb975')
    expect(dark.get('--md-sys-color-surface')).toBe('#19120c')
  })

  it('defines the same colour roles in light and dark', () => {
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort())
    expect(light.size).toBeGreaterThanOrEqual(40)
  })

  it.each(TEXT_PAIRS)('%s on %s reaches 4.5:1 in both themes', (content, background) => {
    for (const scheme of [light, dark]) {
      const text = scheme.get(`--md-sys-color-${content}`)
      const fill = scheme.get(`--md-sys-color-${background}`)
      expect(text, content).toBeDefined()
      expect(fill, background).toBeDefined()
      expect(contrast(text!, fill!)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps control borders (outline) at 3:1 on the surface in both themes', () => {
    for (const scheme of [light, dark]) {
      expect(contrast(scheme.get('--md-sys-color-outline')!, scheme.get('--md-sys-color-surface')!)).toBeGreaterThanOrEqual(3)
    }
  })

  it('turns every MD3 animation off for reduced motion', () => {
    const reduced = blockAfter(tokensCss, '@media (prefers-reduced-motion: reduce)')
    for (const name of ['short', 'medium', 'long']) {
      expect(reduced).toContain(`--md-sys-motion-duration-${name}: 0ms`)
    }
  })
})
