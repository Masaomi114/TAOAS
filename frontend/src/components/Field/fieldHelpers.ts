/** Small helpers shared by the form field components. */

/** The ids used for aria-describedby, so screen readers read hint and error. */
export function describedByIds(id: string, hint?: string, error?: string | string[]): string | undefined {
  const ids = [hint ? `${id}-hint` : '', hasError(error) ? `${id}-error` : ''].filter(Boolean)
  return ids.length > 0 ? ids.join(' ') : undefined
}

/** True when there is at least one error message. */
export function hasError(error?: string | string[]): boolean {
  return Array.isArray(error) ? error.length > 0 : Boolean(error)
}
