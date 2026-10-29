/**
 * The app's release version, for showing to people.
 *
 * package.json holds the machine-readable version ("0.1.0-ea"); Vite puts it
 * into the code as __APP_VERSION__ at build time (see vite.config.ts).
 */

/** The version from package.json, e.g. "0.1.0-ea". */
export const APP_VERSION: string = __APP_VERSION__

/**
 * "0.1.0-ea" → "v0.1.0 EA", "1.2.0" → "v1.2.0".
 * The part after the dash (the pre-release tag) is shown in capitals.
 * Same rule as format_display_version() in backend/app/launcher.py.
 */
export function formatDisplayVersion(version: string): string {
  const dash = version.indexOf('-')
  if (dash === -1) {
    return `v${version}`
  }
  const number = version.slice(0, dash)
  const tag = version.slice(dash + 1)
  return `v${number} ${tag.toUpperCase()}`
}

/** "TAOAS v0.1.0 EA", shown in the account menu. */
export const APP_DISPLAY_NAME = `TAOAS ${formatDisplayVersion(APP_VERSION)}`
