import type { ReactNode } from 'react'
import { Plane } from 'lucide-react'
import { APP_DISPLAY_NAME } from '../lib/version'
import styles from './AuthPage.module.css'

interface AuthLayoutProps {
  /** Headline, e.g. "Sign in". */
  title: string
  /** One sentence under the headline. */
  supporting: string
  /** Shows the linear progress bar while a request is running. */
  isBusy: boolean
  /** Label of the progress bar, e.g. "Signing in". */
  busyLabel: string
  children: ReactNode
}

/**
 * The Material 3 card shared by the sign-in and sign-up pages: logo,
 * headline and supporting text, the form, and the app version below.
 * One column on phones and tablets, two columns on wide screens.
 */
export function AuthLayout({ title, supporting, isBusy, busyLabel, children }: AuthLayoutProps) {
  return (
    <div className={styles.page}>
      <main className={styles.card} aria-labelledby="auth-title" aria-busy={isBusy}>
        {isBusy && (
          <div className={styles.progress} role="progressbar" aria-label={busyLabel}>
            <span className={styles.progressBar} />
          </div>
        )}
        <div className={styles.intro}>
          <div className={styles.logo} aria-hidden="true">
            <Plane size={24} strokeWidth={2} />
          </div>
          <h1 id="auth-title" className={styles.headline}>
            {title}
          </h1>
          <p className={styles.supporting}>{supporting}</p>
        </div>
        {children}
      </main>
      <footer className={styles.footer}>{APP_DISPLAY_NAME}</footer>
    </div>
  )
}
