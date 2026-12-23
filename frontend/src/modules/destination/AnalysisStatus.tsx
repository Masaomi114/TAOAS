import { useEffect, useState } from 'react'

/** Mount only while a request is pending so retries start a fresh timer. */
export function AnalysisStatus({ initial = '' }: { initial?: string }) {
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setWaiting(true), 10_000)
    return () => window.clearTimeout(timer)
  }, [])

  return <span role="status" className="md-body-medium">
    {waiting ? 'Still analyzing your trip. Thanks for your patience.' : initial}
  </span>
}
