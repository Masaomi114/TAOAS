/** name@domain.tld without spaces: the same format check as the backend (RegisterRequest). */
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/**
 * The message for the sign-up email field, or undefined when it looks like an
 * email. Only the format is checked; the address is never verified.
 */
export function emailProblem(email: string): string | undefined {
  const trimmed = email.trim()
  if (trimmed === '') return 'Enter your email'
  if (!EMAIL_PATTERN.test(trimmed)) return 'Enter an email address like name@example.com'
  return undefined
}
