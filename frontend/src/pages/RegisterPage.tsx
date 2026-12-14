import { useRef, useState, type FormEvent } from 'react'
import { AlertCircle, UserRound } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ApiError, apiPost, type UserRead } from '../api/client'
import { OutlinedTextField } from '../components'
import { safeNextPath } from '../components/RequireAuth/currentUser'
import { AuthLayout } from './AuthLayout'
import { emailProblem } from './emailFormat'
import styles from './AuthPage.module.css'

type Step = 'email' | 'password'

/**
 * The sign-up page, in two Material 3 steps like the sign-in page:
 * 1. the email (only its format is checked; no email is sent),
 * 2. the password, typed twice.
 * The new account is signed in straight away and goes to "?next=" or My Trips.
 */
export function RegisterPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nextPath = safeNextPath(searchParams.get('next'))
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [emailError, setEmailError] = useState<string>()
  const [passwordError, setPasswordError] = useState<string>()
  const [confirmationError, setConfirmationError] = useState<string>()
  const [formError, setFormError] = useState<string>()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const confirmationRef = useRef<HTMLInputElement>(null)

  function handleEmailStep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const problem = emailProblem(email)
    setEmailError(problem)
    if (problem) return
    setEmail(email.trim())
    setStep('password')
  }

  async function handlePasswordStep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    const missingPassword = password === '' ? 'Enter a password' : undefined
    const mismatch =
      !missingPassword && confirmation !== password ? "Those passwords don't match. Try again." : undefined
    setPasswordError(missingPassword)
    setConfirmationError(mismatch)
    setFormError(undefined)
    if (missingPassword) return
    if (mismatch) {
      setConfirmation('')
      confirmationRef.current?.focus()
      return
    }

    setIsSubmitting(true)
    try {
      await apiPost<UserRead>('/api/users/register', { email, password })
      navigate(nextPath, { replace: true })
    } catch (error) {
      setIsSubmitting(false)
      if (error instanceof ApiError && (error.status === 409 || error.status === 422)) {
        // The email is taken or not accepted: go back to step 1 and say why there.
        setEmailError(
          error.status === 409
            ? 'An account with this email already exists. Sign in instead.'
            : (error.fieldErrors.email?.[0] ?? 'Enter an email address like name@example.com'),
        )
        setStep('email')
      } else {
        setFormError(error instanceof ApiError ? error.message : 'Something went wrong. Please try again.')
      }
    }
  }

  const signInLink = `/login${searchParams.get('next') ? `?next=${encodeURIComponent(nextPath)}` : ''}`

  if (step === 'email') {
    return (
      <AuthLayout
        title="Create your account"
        supporting="Enter the email you want to sign in with. No confirmation email is sent."
        isBusy={false}
        busyLabel="Creating your account"
      >
        <form className={styles.form} noValidate onSubmit={handleEmailStep}>
          <OutlinedTextField
            label="Email"
            type="email"
            value={email}
            onChange={(value) => {
              setEmail(value)
              setEmailError(undefined)
            }}
            autoComplete="email"
            error={emailError}
            autoFocus
          />
          <div className={styles.actions}>
            <Link to={signInLink} className={styles.textButton}>
              Sign in instead
            </Link>
            <button type="submit" className={styles.filledButton}>
              Next
            </button>
          </div>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Choose a password"
      supporting="You'll use it with this email to sign in to TAOAS."
      isBusy={isSubmitting}
      busyLabel="Creating your account"
    >
      <form className={styles.form} noValidate onSubmit={handlePasswordStep}>
        <p className={styles.chosenEmail}>
          <span className={styles.chosenEmailIcon} aria-hidden="true">
            <UserRound size={16} strokeWidth={2} />
          </span>
          {email}
        </p>
        {/* Lets password managers save the new password with this email. */}
        <input type="email" value={email} autoComplete="username" readOnly hidden />
        <OutlinedTextField
          label="Password"
          type="password"
          value={password}
          onChange={(value) => {
            setPassword(value)
            setPasswordError(undefined)
          }}
          autoComplete="new-password"
          error={passwordError}
          passwordToggle
          autoFocus
        />
        <OutlinedTextField
          label="Confirm password"
          type="password"
          value={confirmation}
          onChange={(value) => {
            setConfirmation(value)
            setConfirmationError(undefined)
          }}
          autoComplete="new-password"
          error={confirmationError}
          inputRef={confirmationRef}
          passwordToggle
        />

        {formError && (
          <p className={styles.formError} role="alert">
            <AlertCircle size={20} strokeWidth={2} aria-hidden="true" />
            {formError}
          </p>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setStep('email')
              setFormError(undefined)
            }}
            disabled={isSubmitting}
          >
            Back
          </button>
          <button type="submit" className={styles.filledButton} disabled={isSubmitting}>
            {isSubmitting ? 'Creating account…' : 'Create account'}
          </button>
        </div>
      </form>
    </AuthLayout>
  )
}
