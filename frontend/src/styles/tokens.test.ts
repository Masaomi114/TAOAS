/**
 * tokens.css repeats the dark values twice (for "dark" and for "system" when
 * the OS is dark). This test makes sure the two copies never drift apart,
 * and that every token used in a CSS file is actually defined.
 */
import { describe, expect, it } from 'vitest'
import tokensCss from './tokens.css?raw'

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
