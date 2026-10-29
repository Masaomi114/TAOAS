import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router'
import type { LucideIcon } from 'lucide-react'
import { Spinner } from '../Spinner/Spinner'
import styles from './Button.module.css'

export type ButtonVariant = 'primary' | 'secondary' | 'plain'
export type ButtonSize = 'small' | 'medium' | 'large'

interface SharedButtonProps {
  /**
   * primary: filled accent — the ONE main action on a screen (e.g. "Save").
   * secondary: tinted — other useful actions (e.g. "Try Again").
   * plain: text only — low-emphasis actions (e.g. "Cancel").
   */
  variant?: ButtonVariant
  size?: ButtonSize
  /** Optional lucide-react icon shown before the label. */
  icon?: LucideIcon
  /** Stretch to the full width of the parent (useful on phones). */
  fullWidth?: boolean
  children: ReactNode
}

/** Build the CSS class list shared by Button and ButtonLink. */
function buttonClassName(variant: ButtonVariant, size: ButtonSize, fullWidth: boolean, extra?: string): string {
  return [styles.button, styles[variant], styles[size], fullWidth ? styles.fullWidth : '', extra ?? '']
    .filter(Boolean)
    .join(' ')
}

interface ButtonProps extends SharedButtonProps, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Shows a spinner and blocks clicks, e.g. while a form is saving. */
  loading?: boolean
}

/**
 * The standard button. Use it for every action that is not navigation.
 * For a button that goes to another page, use ButtonLink.
 */
export function Button({
  variant = 'secondary',
  size = 'medium',
  icon: Icon,
  fullWidth = false,
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClassName(variant, size, fullWidth, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner size={15} /> : Icon && <Icon size={17} strokeWidth={1.75} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  )
}

type ButtonLinkProps = SharedButtonProps & Omit<LinkProps, 'children'>

/** Looks like a Button but navigates like a link, e.g. the "New Trip" button. */
export function ButtonLink({
  variant = 'secondary',
  size = 'medium',
  icon: Icon,
  fullWidth = false,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link className={buttonClassName(variant, size, fullWidth, className)} {...rest}>
      {Icon && <Icon size={17} strokeWidth={1.75} aria-hidden="true" />}
      <span>{children}</span>
    </Link>
  )
}
