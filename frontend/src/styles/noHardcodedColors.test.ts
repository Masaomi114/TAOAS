/**
 * Design rule: components and pages never hard-code colours (AGENTS.md
 * frontend rule 5). Every .css / .module.css file under src/ is scanned,
 * except src/styles/tokens.css, which is the one place colours are defined.
 *
 * If this test fails, replace the colour with a token, e.g.
 *   color: #8e8e93;            →  color: var(--color-secondary-label);
 * If no token fits, ask the integration lead to add one to tokens.css.
 */
import { describe, expect, it } from 'vitest'

// Vite reads every CSS file as plain text (no Node.js file APIs needed).
const cssFiles = import.meta.glob('/src/**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

const TOKENS_FILE = '/src/styles/tokens.css'

/** Allowed colour keywords. */
const ALLOWED_KEYWORDS = new Set(['transparent', 'currentcolor', 'inherit'])

/** All CSS named colours (from the CSS Color Module), in lower case. */
const NAMED_COLORS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
    'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
    'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid ' +
    'darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ' +
    'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow ' +
    'lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
    'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise ' +
    'mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab ' +
    'orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru ' +
    'pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
    'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan ' +
    'teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen ' +
    // System colours are also named colours.
    'canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext ' +
    'highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext'
  ).split(' '),
)

/** Colour functions that create a colour from numbers. */
const COLOR_FUNCTION = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/i
const HEX_COLOR = /#[0-9a-f]{3,8}\b/i

/**
 * Return a description of every hard-coded colour in a CSS text.
 * Only declaration values are checked (the part after "property:").
 */
export function findHardcodedColors(css: string): string[] {
  const problems: string[] = []
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  // Matches "property: value" up to ";" or "}".
  // Local custom properties (e.g. --separator-inset: 56px) are checked too.
  const declaration = /([a-z-]+)\s*:\s*([^;{}]+)/gi
  for (const match of withoutComments.matchAll(declaration)) {
    const property = match[1]
    // Remove var(--token-name) so token names are not mistaken for colours.
    const value = match[2].replace(/var\(\s*--[a-z0-9-]+\s*\)/gi, 'var()')
    if (HEX_COLOR.test(value)) {
      problems.push(`${property}: ${value.trim()} (hex colour)`)
    }
    if (COLOR_FUNCTION.test(value)) {
      problems.push(`${property}: ${value.trim()} (colour function)`)
    }
    for (const word of value.toLowerCase().split(/[^a-z]+/)) {
      if (NAMED_COLORS.has(word) && !ALLOWED_KEYWORDS.has(word)) {
        problems.push(`${property}: ${value.trim()} (named colour "${word}")`)
      }
    }
  }
  return problems
}

describe('findHardcodedColors (the checker itself)', () => {
  it('finds hex, rgb(), rgba(), hsl() and named colours', () => {
    expect(findHardcodedColors('.a { color: #fff; }')).toHaveLength(1)
    expect(findHardcodedColors('.a { background: rgb(0, 0, 0); }')).toHaveLength(1)
    expect(findHardcodedColors('.a { border-color: rgba(0,0,0,.5); }')).toHaveLength(1)
    expect(findHardcodedColors('.a { color: hsl(210 50% 50%); }')).toHaveLength(1)
    expect(findHardcodedColors('.a { color: red; }')).toHaveLength(1)
    expect(findHardcodedColors('.a { box-shadow: 0 1px 2px black; }')).toHaveLength(1)
    expect(findHardcodedColors('.a { --my-colour: #123456; }')).toHaveLength(1)
  })

  it('allows tokens, transparent, currentColor and inherit', () => {
    expect(findHardcodedColors('.a { color: var(--color-label); background: transparent; }')).toEqual([])
    expect(findHardcodedColors('.a { border-color: currentColor; fill: inherit; }')).toEqual([])
    expect(findHardcodedColors('#main { white-space: nowrap; }')).toEqual([])
  })

  it('ignores comments', () => {
    expect(findHardcodedColors('/* was #fff */ .a { color: var(--color-label); }')).toEqual([])
  })
})

describe('CSS files use colour tokens only', () => {
  const filesToCheck = Object.keys(cssFiles).filter((path) => path !== TOKENS_FILE)

  it('finds the CSS files to check', () => {
    expect(filesToCheck.length).toBeGreaterThan(5)
    expect(Object.keys(cssFiles)).toContain(TOKENS_FILE)
  })

  it.each(filesToCheck)('%s has no hard-coded colours', (path) => {
    expect(findHardcodedColors(cssFiles[path])).toEqual([])
  })
})
