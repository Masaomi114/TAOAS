import { describe, expect, it } from 'vitest'
import { APP_DISPLAY_NAME, APP_VERSION, formatDisplayVersion } from './version'

describe('formatDisplayVersion', () => {
  it('turns a pre-release version into the text people see', () => {
    expect(formatDisplayVersion('0.1.0-ea')).toBe('v0.1.0 EA')
    expect(formatDisplayVersion('0.2.0-beta')).toBe('v0.2.0 BETA')
  })

  it('shows a normal release with just a "v" in front', () => {
    expect(formatDisplayVersion('1.0.0')).toBe('v1.0.0')
  })
})

describe('APP_VERSION', () => {
  it('is the semantic version from package.json, set by vite.config.ts', () => {
    expect(APP_VERSION).toBe(__APP_VERSION__)
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/)
    expect(APP_DISPLAY_NAME).toBe(`TAOAS ${formatDisplayVersion(APP_VERSION)}`)
  })
})
