import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertCircle } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ApiError, apiGet, apiPost, type UserRead } from '../api/client'
import { OutlinedTextField } from '../components'
import { safeNextPath } from '../components/RequireAuth/currentUser'
import { AuthLayout } from './AuthLayout'
import styles from './AuthPage.module.css'

const WRONG_CREDENTIALS = 'Incorrect email or password. Try again.'

/**
 * The sign-in page, designed with Material 3: outlined text fields, a
 * password visibility toggle, a "Create account" text button and a filled
 * "Sign in" button, with a linear progress bar while signing in.
 *
 * After signing in, the user goes back to the page in "?next=" (or My Trips).
 */
export function LoginPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nextPath = safeNextPath(searchParams.get('next'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [emailError, setEmailError] = useState<string>()
  const [passwordError, setPasswordError] = useState<string>()
  const [credentialsWrong, setCredentialsWrong] = useState(false)
  const [formError, setFormError] = useState<string>()
  const passwordRef = useRef<HTMLInputElement>(null)

  // Someone who is already signed in goes straight on.
  useEffect(() => {
    let isCurrent = true
    apiGet<UserRead>('/api/users/me').then(
      () => {
        if (isCurrent) navigate(nextPath, { replace: true })
      },
      () => {},
    )
    return () => {
      isCurrent = false
    }
  }, [navigate, nextPath])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    const missingEmail = email.trim() === '' ? 'Enter your email' : undefined
    const missingPassword = password === '' ? 'Enter your password' : undefined
    setEmailError(missingEmail)
    setPasswordError(missingPassword)
    setCredentialsWrong(false)
    setFormError(undefined)
    if (missingEmail || missingPassword) return

    setIsSubmitting(true)
    try {
      await apiPost<UserRead>('/api/users/login', { email: email.trim(), password })
      navigate(nextPath, { replace: true })
    } catch (error) {
      setIsSubmitting(false)
      if (error instanceof ApiError && error.kind === 'unauthorized') {
        setCredentialsWrong(true)
        setPasswordError(WRONG_CREDENTIALS)
        setPassword('')
        passwordRef.current?.focus()
      } else {
        setFormError(error instanceof ApiError ? error.message : 'Something went wrong. Please try again.')
      }
    }
  }

  const nextQuery = searchParams.get('next') ? `?next=${encodeURIComponent(nextPath)}` : ''

  return (
    <AuthLayout
      title="Sign in"
      supporting="Use your TAOAS account to plan, budget and record your trips."
      isBusy={isSubmitting}
      busyLabel="Signing in"
    >
      <form className={styles.form} noValidate onSubmit={handleSubmit}>
        <OutlinedTextField
          label="Email"
          type="email"
          value={email}
          onChange={(value) => {
            setEmail(value)
            setEmailError(undefined)
            setCredentialsWrong(false)
          }}
          autoComplete="username"
          error={emailError}
          invalid={credentialsWrong}
          autoFocus
        />
        <OutlinedTextField
          label="Password"
          type="password"
          value={password}
          onChange={(value) => {
            setPassword(value)
            setPasswordError(undefined)
            setCredentialsWrong(false)
          }}
          autoComplete="current-password"
          error={passwordError}
          inputRef={passwordRef}
          passwordToggle
        />

        {formError && (
          <p className={styles.formError} role="alert">
            <AlertCircle size={20} strokeWidth={2} aria-hidden="true" />
            {formError}
          </p>
        )}

        <div className={styles.actions}>
          <Link to={`/register${nextQuery}`} className={styles.textButton}>
            Create account
          </Link>
          <button type="submit" className={styles.filledButton} disabled={isSubmitting}>
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
        <Link to="/moments" className={styles.textButton}>Browse Travel Moments as a guest</Link>
      </form>
    </AuthLayout>
  )
}
