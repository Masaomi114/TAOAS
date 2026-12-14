import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertCircle, Eye, EyeOff, Plane } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router'
import { ApiError, apiGet, apiPost, type UserRead } from '../api/client'
import { safeNextPath } from '../components/RequireAuth/currentUser'
import { APP_DISPLAY_NAME } from '../lib/version'
import styles from './LoginPage.module.css'

const WRONG_CREDENTIALS = 'Incorrect email or password. Try again.'

interface OutlinedTextFieldProps {
  label: string
  type: string
  value: string
  onChange: (value: string) => void
  autoComplete: string
  /** Error message shown below the field (Material 3 "supporting text"). */
  error?: string
  /** Marks the field as wrong without its own message (the message is elsewhere). */
  invalid?: boolean
  trailing?: ReactNode
  inputRef?: React.Ref<HTMLInputElement>
  autoFocus?: boolean
}

/**
 * A Material 3 outlined text field: a 56 px box with a label that floats into
 * the outline when the field has focus or a value, and red outline, label and
 * supporting text when it is wrong.
 */
function OutlinedTextField({
  label,
  type,
  value,
  onChange,
  autoComplete,
  error,
  invalid = false,
  trailing,
  inputRef,
  autoFocus,
}: OutlinedTextFieldProps) {
  const id = useId()
  const supportingId = `${id}-supporting`
  const isInvalid = invalid || Boolean(error)
  const classNames = [styles.field, isInvalid ? styles.fieldError : '', trailing ? styles.fieldWithTrailing : '']
  return (
    <div className={classNames.filter(Boolean).join(' ')}>
      <div className={styles.fieldBox}>
        {/* placeholder=" " lets CSS know when the field is empty (:placeholder-shown). */}
        <input
          ref={inputRef}
          id={id}
          className={styles.input}
          type={type}
          value={value}
          placeholder=" "
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          spellCheck={false}
          aria-invalid={isInvalid}
          aria-describedby={error ? supportingId : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {trailing && <div className={styles.trailing}>{trailing}</div>}
      </div>
      {error && (
        <p id={supportingId} className={styles.supportingText} role="alert">
          <AlertCircle size={16} strokeWidth={2} aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * The sign-in page, designed with Material 3: a large rounded card on a tinted
 * background (one column on phones and tablets, two columns on wide screens),
 * outlined text fields, a password visibility toggle, a filled "Sign in"
 * button and a linear progress bar while signing in.
 *
 * After signing in, the user goes back to the page in "?next=" (or My Trips).
 */
export function LoginPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nextPath = safeNextPath(searchParams.get('next'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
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

  return (
    <div className={styles.page}>
      <main className={styles.card} aria-labelledby="login-title" aria-busy={isSubmitting}>
        {isSubmitting && (
          <div className={styles.progress} role="progressbar" aria-label="Signing in">
            <span className={styles.progressBar} />
          </div>
        )}

        <div className={styles.intro}>
          <div className={styles.logo} aria-hidden="true">
            <Plane size={24} strokeWidth={2} />
          </div>
          <h1 id="login-title" className={styles.headline}>
            Sign in
          </h1>
          <p className={styles.supporting}>Use your TAOAS account to plan, budget and record your trips.</p>
        </div>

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
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(value) => {
              setPassword(value)
              setPasswordError(undefined)
              setCredentialsWrong(false)
            }}
            autoComplete="current-password"
            error={passwordError}
            inputRef={passwordRef}
            trailing={
              <button
                type="button"
                className={styles.iconButton}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((shown) => !shown)}
              >
                {showPassword ? (
                  <EyeOff size={24} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Eye size={24} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            }
          />

          {formError && (
            <p className={styles.formError} role="alert">
              <AlertCircle size={20} strokeWidth={2} aria-hidden="true" />
              {formError}
            </p>
          )}

          <div className={styles.actions}>
            <button type="submit" className={styles.filledButton} disabled={isSubmitting}>
              {isSubmitting ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
        </form>
      </main>
      <footer className={styles.footer}>{APP_DISPLAY_NAME}</footer>
    </div>
  )
}
