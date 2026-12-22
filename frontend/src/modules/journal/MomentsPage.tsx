import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, ChevronLeft, ChevronRight, Heart, MapPin, MessageCircle, NotebookPen, RefreshCw, Search, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ApiError, apiGet, apiPatch, apiPost, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, ButtonLink, EmptyState, ErrorState, LoadingState } from '../../components'
import { useCurrentUser } from '../../components/RequireAuth/currentUser'
import { useWideLayout } from '../../components/AppShell/shellLayout'
import { formatDateTime } from '../../lib/format'
import styles from './MomentsPage.module.css'

type Moment = Schemas['MomentRead']
type Comment = Schemas['CommentRead']
const topics = ['All', 'City walks', 'Islands', 'Nature', 'Food']


function Author({ name }: { name: string }) {
  return <span className={styles.author}>
    <span aria-hidden="true" className={styles.avatar}>{name.slice(0, 1).toUpperCase()}</span>
    <span>{name}</span>
  </span>
}

function Conversation({ id, onChange }: { id: number; onChange: (count: number) => void }) {
  const path = `/api/journal/moments/${id}/comments` as const
  const { data, error, reload } = useApi(path, () => apiGet<Comment[]>(path))
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !draft.trim() || !data) return
    setBusy(true)
    setNotice('')
    try {
      await apiPost<Comment, Schemas['CommentCreate']>(path, { text: draft.trim() })
      setDraft('')
      onChange(data.length + 1)
      reload()
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Could not post your comment.')
    } finally {
      setBusy(false)
    }
  }
  if (error) return <ErrorState title="Comments unavailable" message={error.message} onRetry={reload} />
  return (
    <section className={styles.thread} aria-label="Comments">
      <h3>Comments{data ? ' · ' + data.length : ''}</h3>
      <form onSubmit={submit} className={styles.inline}>
        <input aria-label="Comment" placeholder="Write a comment…" maxLength={500} disabled={busy}
          value={draft} onChange={event => setDraft(event.target.value)} />
        <Button variant="filled" type="submit" disabled={!draft.trim() || !data || busy}>Post</Button>
      </form>
      {notice && <p role="alert">{notice}</p>}
      {data?.length === 0 && <p>Start the conversation.</p>}
      {data?.map(comment => <div key={comment.id} className={styles.comment}>
        <strong>{comment.author_name}</strong> <time>{formatDateTime(comment.created_at)}</time>
        <p>{comment.text}</p>
      </div>)}
    </section>
  )
}

function MomentCard({ item, open, show, close }: {
  item: Moment; open: boolean; show: () => void; close: () => void
}) {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(0)
  const [reaction, setReaction] = useState<Schemas['LikeRead']>(item)
  const [count, setCount] = useState(item.comment_count)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [removed, setRemoved] = useState(false)
  const photos = item.photo_paths
  const [title, ...body] = item.text.split('\n')
  const [params] = useSearchParams()
  const login = '/login?next=' + encodeURIComponent(`/moments?page=${params.get('page') || 1}&post=${item.entry_id}`)

  useEffect(() => {
    const node = dialog.current
    if (open && node) node.showModal()
    return () => node?.close()
  }, [open])

  async function toggle() {
    if (!user) return navigate(login)
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      setReaction(await apiPatch<Schemas['LikeRead'], Schemas['LikeRequest']>(
        `/api/journal/moments/${item.entry_id}/like`, { liked: !reaction.liked },
      ))
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) navigate(login)
      else if (cause instanceof ApiError && cause.status === 404) {
        setRemoved(true)
        if (open) close()
      } else setNotice('Could not update your like. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (removed) return <p role="status">This post is no longer available.</p>
  const heart = <button className={styles.icon} type="button" onClick={toggle} disabled={busy}
    aria-label={reaction.liked ? 'Unlike' : 'Like'} aria-pressed={reaction.liked}>
    <Heart size={18} fill={reaction.liked ? 'currentColor' : 'none'} />{reaction.like_count}
  </button>
  return (
    <article className={styles.card} aria-label={`Post by ${item.author_name}`}>
      <button className={styles.open} onClick={show} type="button">
        <span className={styles.cover}>
          {photos.length > 0 ? <img src={photos[0]} loading="lazy" alt="Travel photo 1" />
            : <span className={styles.quote}>{title}</span>}
          {item.place_name && <span className={styles.place}><MapPin size={14} />{item.place_name}</span>}
          {photos.length > 1 && <span className={styles.album}><Camera size={14} />{photos.length}</span>}
        </span>
        <span className={styles.title}>{photos.length ? title || item.place_name : item.place_name}</span>
      </button>
      <footer className={styles.footer}>
        <Author name={item.author_name} />
        {heart}
        <button className={styles.icon} type="button" aria-label="View comments" onClick={show}>
          <MessageCircle size={18} />{count}
        </button>
      </footer>
      {!open && notice && <p role="alert">{notice}</p>}
      {open && (
        <dialog ref={dialog} className={styles.dialog} aria-label="Travel story"
          onCancel={event => { event.preventDefault(); close() }}
          onClick={event => { if (event.target === event.currentTarget) close() }}>
          <div className={styles.detail}>
            <button className={styles.close} onClick={close} aria-label="Close"><X /></button>
            {photos.length > 0 && <div className={styles.photo}>
              <img src={photos[index]} alt={item.place_name ?? 'Travel photo'} />
              {photos.length > 1 && <div className={styles.pager}>
                <button onClick={() => setIndex((index + photos.length - 1) % photos.length)} aria-label="Previous photo"><ChevronLeft /></button>
                <span>{index + 1} / {photos.length}</span>
                <button onClick={() => setIndex((index + 1) % photos.length)} aria-label="Next photo"><ChevronRight /></button>
              </div>}
            </div>}
            <div className={styles.copy}>
              <Author name={item.author_name} />
              <time>{formatDateTime(item.published_at)} · {item.sample_topic ? 'Sample story' : item.public_moment ? 'Public' : 'Restricted'}</time>
              <h2>{title || item.place_name}</h2>
              <p className={styles.body}>{body.join('\n')}</p>
              {item.place_name && <span className={styles.inline}><MapPin size={16} />{item.place_name}</span>}
              {item.source_url && <a className={styles.credit} href={item.source_url} target="_blank" rel="noreferrer">Photo · {item.photo_credit}</a>}
              <div className={styles.inline}>{heart}<span>{count} comments</span></div>
              {notice && <p role="alert">{notice}</p>}
              {user ? <Conversation id={item.entry_id} onChange={setCount} />
                : <Link className={styles.prompt} to={login}>Sign in to like and join the conversation →</Link>}
            </div>
          </div>
        </dialog>
      )}
    </article>
  )
}

export function MomentsPage() {
  useWideLayout()
  const user = useCurrentUser()
  const [params, setParams] = useSearchParams()
  const [topic, setTopic] = useState('All')
  const [query, setQuery] = useState('')
  const page = Math.max(1, Number(params.get('page')) || 1)
  const path = `/api/journal/moments?page=${page}` as const
  const { data, error, isLoading, reload } = useApi(path, () => apiGet<Schemas['MomentPage']>(path))
  const hasSamples = data?.items.some(item => Boolean(item.sample_topic))
  const activeTopic = hasSamples ? topic : 'All'
  const visible = data?.items.filter(item =>
    (activeTopic === 'All' || (activeTopic === 'Community' ? !item.sample_topic : item.sample_topic === activeTopic)) &&
    [item.place_name, item.text, item.author_name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const selected = Number(params.get('post'))
  const base = new URLSearchParams({ page: String(page) })
  return (
    <section className={styles.feed} aria-labelledby="explore-heading">
      <header className={styles.heading}>
        <div className={styles.headingBlock}>
          <h1 id="explore-heading">Travel Moments</h1>
          <p className={styles.subtitle}>Public stories shared by travellers across Malaysia.</p>
        </div>
        <label className={styles.search}>
          <Search size={19} />
          <input type="search" aria-label="Search stories" placeholder="Filter stories on this page…"
            value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <ButtonLink variant="filled" icon={NotebookPen} to={user ? '/trips' : '/login?next=%2Ftrips'}>My trips</ButtonLink>
      </header>
      <nav className={styles.filters} aria-label="Browse moments">
        {hasSamples && [...topics, 'Community'].map(name => (
          <button key={name} aria-pressed={topic === name} onClick={() => setTopic(name)}>{name}</button>
        ))}
        <button onClick={reload} aria-label="Refresh" title="Refresh"><RefreshCw size={17} /></button>
      </nav>
      {hasSamples && topic !== 'Community' && <p className={styles.intro}>Malaysia collection · Sample stories and community posts</p>}
      {isLoading && <LoadingState label="Loading moments" rows={3} />}
      {error && <ErrorState title="Could not load moments" message={error.message} onRetry={reload} />}
      {visible?.length === 0 && <EmptyState icon={Camera} title="No moments here yet"
        message="Try a different search or publish a post from your trip journal." />}
      {selected > 0 && visible && !visible.some(item => item.entry_id === selected) &&
        <p role="status">This moment is unavailable.</p>}
      <div className={styles.grid}>
        {visible?.map(item => <MomentCard key={item.entry_id} item={item} open={selected === item.entry_id}
          show={() => setParams({ page: String(page), post: String(item.entry_id) })}
          close={() => setParams(base, { replace: true })} />)}
      </div>
      {(page > 1 || data?.has_more) && <nav className={styles.inline} aria-label="Feed pages">
        <Button variant="outlined" disabled={isLoading || page === 1} onClick={() => setParams({page: String(page - 1)})}>Newer</Button>
        <span className="md-label-large">Page {page}</span>
        <Button variant="outlined" disabled={isLoading || !data?.has_more} onClick={() => setParams({page: String(page + 1)})}>Older</Button>
      </nav>}
    </section>
  )
}
