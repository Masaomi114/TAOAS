import { useState } from 'react'
import { Heart, MapPin, NotebookPen, RefreshCw, UsersRound } from 'lucide-react'
import { ApiError, apiGet, apiPatch, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, ButtonLink, EmptyState, ErrorState, LoadingState } from '../../components'
import { formatDateTime, pluralize } from '../../lib/format'
import { PostPhotos } from './JournalPhotos'
import styles from './MomentsPage.module.css'

function MomentCard({ item }: { item: Schemas['MomentRead'] }) {
  const [reaction, setReaction] = useState<Schemas['LikeRead']>(item)
  const [pending, setPending] = useState(false)
  const [removed, setRemoved] = useState(false)
  const [error, setError] = useState(false)

  async function toggleLike() {
    if (pending) return
    setPending(true)
    setError(false)
    try {
      setReaction(await apiPatch<Schemas['LikeRead'], Schemas['LikeRequest']>(
        `/api/journal/moments/${item.entry_id}/like`, { liked: !reaction.liked },
      ))
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) setRemoved(true)
      else setError(true)
    } finally {
      setPending(false)
    }
  }

  if (removed) return <p role="status">This post is no longer available.</p>
  const initials = item.author_name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
  return (
    <article className={styles.card} aria-label={`Post by ${item.author_name}`}>
      <header className={styles.author}>
        <span className={styles.avatar} aria-hidden="true">{initials}</span>
        <div>
          <h2 className={styles.name}>{item.author_name}</h2>
          <time dateTime={item.published_at}>{formatDateTime(item.published_at)}</time>
        </div>
      </header>
      {item.place_name && <p className={styles.place}><MapPin size={16} aria-hidden="true" />{item.place_name}</p>}
      {item.text && <p className={styles.body}>{item.text}</p>}
      <PostPhotos photos={item.photo_paths} />
      <footer className={styles.actions}>
        <button type="button" className={styles.like} aria-pressed={reaction.liked}
          disabled={pending} onClick={toggleLike}>
          <Heart size={19} aria-hidden="true" fill={reaction.liked ? 'currentColor' : 'none'} />
          {reaction.liked ? 'Unlike' : 'Like'}
        </button>
        <span aria-live="polite">{pluralize(reaction.like_count, 'like')}</span>
        {error && <span role="alert">Could not update your like. Try again.</span>}
      </footer>
    </article>
  )
}

export function MomentsPage() {
  const [page, setPage] = useState(1)
  const path = `/api/journal/moments?page=${page}` as const
  const { data, error, isLoading, reload } = useApi(path, () => apiGet<Schemas['MomentPage']>(path))

  return (
    <section className={styles.feed} aria-labelledby="moments-title">
      <header className={styles.heading}>
        <div>
          <h1 id="moments-title">Travel Moments</h1>
          <p>Latest journal posts shared with signed-in travelers.</p>
        </div>
        <ButtonLink to="/trips" variant="tonal" icon={NotebookPen}>My trips</ButtonLink>
      </header>
      <div className={styles.heading}>
        <span className={styles.tip}>To share a moment, open a trip’s Journal and choose Travel Moments.</span>
        <Button variant="text" icon={RefreshCw} disabled={isLoading} onClick={reload}>Refresh</Button>
      </div>
      {isLoading && <LoadingState label="Loading moments" rows={3} />}
      {error && <ErrorState title="Could not load moments" message={error.message} onRetry={reload} />}
      {data && !data.items.length && (
        <EmptyState icon={UsersRound} title="No moments here yet" message="Posts marked Only me stay in your journal." />
      )}
      {data?.items.map(item => <MomentCard key={item.entry_id} item={item} />)}
      {(page > 1 || data?.has_more) && (
        <nav className={styles.heading} aria-label="Feed pages">
          <Button disabled={isLoading || page === 1} onClick={() => setPage(page - 1)}>Newer</Button>
          <span>Page {page}</span>
          <Button disabled={isLoading || !data?.has_more} onClick={() => setPage(page + 1)}>Older</Button>
        </nav>
      )}
    </section>
  )
}
