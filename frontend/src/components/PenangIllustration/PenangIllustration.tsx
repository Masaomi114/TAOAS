import penangDark from '../../assets/penang-dark.png'
import penangLight from '../../assets/penang-light.png'
import { useTheme } from '../../theme/useTheme'
import styles from './PenangIllustration.module.css'

interface PenangIllustrationProps {
  /** Extra class for size and placement, set by the page. */
  className?: string
}

/**
 * The George Town illustration for the assistant home page, in the light or
 * dark version that matches the theme on screen. It is decorative only
 * (empty alt), so any heading must be real text placed next to it.
 * If the image fails to load, nothing on the page depends on it.
 */
export function PenangIllustration({ className }: PenangIllustrationProps) {
  const { resolvedTheme } = useTheme()
  const source = resolvedTheme === 'dark' ? penangDark : penangLight
  return (
    <img
      src={source}
      alt=""
      data-theme-variant={resolvedTheme}
      className={[styles.illustration, className ?? ''].filter(Boolean).join(' ')}
      decoding="async"
    />
  )
}
