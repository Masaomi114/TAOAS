import { useEffect, useEffectEvent, useState } from 'react'
import { ApiError } from './client'

/** What useApi() returns. */
export interface ApiResult<T> {
  /** The loaded data, or undefined while loading or after an error. */
  data: T | undefined
  /** The error, if loading failed. */
  error: ApiError | undefined
  isLoading: boolean
  /** Load the data again, e.g. from a "Try Again" button. */
  reload: () => void
}

interface LoadedState<T> {
  /** Which request this result belongs to. */
  requestKey: string
  data?: T
  error?: ApiError
}

/**
 * Load data when a page opens, with loading and error states.
 *
 * `key` identifies the request: when it changes (for example a different
 * trip ID) the data is loaded again. `load` does the actual call through
 * api/client.ts.
 *
 * Example:
 *   const { data, error, isLoading, reload } = useApi(`itinerary-${tripId}`, () =>
 *     apiGet<Itinerary>(`/api/itinerary/${tripId}`),
 *   )
 */
export function useApi<T>(key: string, load: () => Promise<T>): ApiResult<T> {
  const [reloadCount, setReloadCount] = useState(0)
  const [state, setState] = useState<LoadedState<T> | null>(null)
  const requestKey = `${key}#${reloadCount}`

  // useEffectEvent lets the effect call the latest `load` without re-running.
  const runLoad = useEffectEvent(load)

  useEffect(() => {
    // Ignore a result that arrives after the page moved on to another request.
    let isCurrent = true
    runLoad().then(
      (data) => {
        if (isCurrent) setState({ requestKey, data })
      },
      (error: unknown) => {
        if (!isCurrent) return
        const apiError =
          error instanceof ApiError
            ? error
            : new ApiError('Something went wrong while loading. Please try again.', 0, 'server')
        setState({ requestKey, error: apiError })
      },
    )
    return () => {
      isCurrent = false
    }
  }, [requestKey])

  const isCurrentResult = state?.requestKey === requestKey
  return {
    data: isCurrentResult ? state.data : undefined,
    error: isCurrentResult ? state.error : undefined,
    isLoading: !isCurrentResult,
    reload: () => setReloadCount((count) => count + 1),
  }
}
