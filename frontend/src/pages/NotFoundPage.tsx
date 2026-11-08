import { SearchX } from 'lucide-react'
import { ButtonLink, EmptyState, LargeTitleHeader } from '../components'

/** Shown for any URL that has no page. */
export function NotFoundPage() {
  return (
    <div>
      <LargeTitleHeader title="Not Found" />
      <EmptyState
        icon={SearchX}
        title="This page does not exist"
        message="The link may be broken, or the page may have moved."
        action={
          <ButtonLink to="/trips" variant="primary">
            Go to My Trips
          </ButtonLink>
        }
      />
    </div>
  )
}
