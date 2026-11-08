import { Badge } from '../Badge/Badge'

interface EstimatedBadgeProps {
  /** The "is_estimate" field from the API. Nothing is shown when false. */
  isEstimate: boolean
  /** Where the estimate comes from (AGENTS.md rule 6), shown as a tooltip. */
  source?: string | null
}

/**
 * A small "Estimated" pill with a soft warning tint.
 * ALWAYS show it next to values that have is_estimate: true (AGENTS.md rule 6),
 * and show the source too (for example with SourceInfo).
 */
export function EstimatedBadge({ isEstimate, source }: EstimatedBadgeProps) {
  if (!isEstimate) {
    return null
  }
  return (
    <Badge tone="warning" title={source ? `Estimated from ${source}` : 'Estimated value'}>
      Estimated
    </Badge>
  )
}
