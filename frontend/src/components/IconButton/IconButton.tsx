import type { ButtonHTMLAttributes } from 'react'
import type { LucideIcon } from 'lucide-react'
import styles from './IconButton.module.css'

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: LucideIcon
  /** Required: what the button does, read by screen readers (e.g. "More options"). */
  label: string
  /** "tinted" uses the accent colour; "neutral" uses the label colour. */
  tone?: 'tinted' | 'neutral'
}

/**
 * A 44 × 44 px button that shows only an icon, e.g. the "more" button in the
 * navigation bar. Always give it a `label`.
 */
export function IconButton({ icon: Icon, label, tone = 'tinted', type = 'button', className, ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={[styles.iconButton, styles[tone], className ?? ''].filter(Boolean).join(' ')}
      {...rest}
    >
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
    </button>
  )
}
