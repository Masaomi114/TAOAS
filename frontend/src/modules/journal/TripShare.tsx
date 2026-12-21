import { useState } from 'react'
import { Copy, Link2, Share2, TriangleAlert } from 'lucide-react'
import { apiDelete, apiGet, apiPost, type JournalRead, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Badge, Button, Card, TextField } from '../../components'
import { pluralize } from '../../lib/format'
import styles from './JournalPage.module.css'

function timestamp(value: string) {
  return Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(value) ? value : value + 'Z')
}

function postedDay(value: string) {
  return new Date(timestamp(value) + 8 * 3600000).toISOString().slice(0, 10)
}

export function TripShare({ journal }: { journal: JournalRead }) {
  const path = `/api/journal/${journal.journal_id}/album-link` as const
  const { data, error, isLoading, reload } = useApi(path, () => apiGet<Schemas['PostShareLink']>(path))
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(() =>
    journal.entries.filter(entry => entry.public_moment).map(entry => entry.entry_id))
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [confirming, setConfirming] = useState(false)
  const url = data?.url ? new URL(data.url, window.location.origin).href : ''
  const entries = [...journal.entries].sort((a, b) =>
    timestamp(a.created_at) - timestamp(b.created_at) || a.entry_id - b.entry_id)
  const chosen = entries.filter(entry => selected.includes(entry.entry_id))
  const privateCount = chosen.filter(entry => !entry.public_moment).length
  const visible = preview ? chosen : entries

  async function changeLink(create: boolean) {
    setBusy(true)
    setFailure('')
    setNotice('')
    try {
      if (create) {
        const posts = visible.map(({ entry_id, updated_at }) => ({ entry_id, updated_at }))
        await apiPost<Schemas['PostShareLink'], Schemas['AlbumRequest']>(path, { posts })
      } else {
        await apiDelete(path)
      }
      setPreview(false)
      setConfirming(false)
      setNotice(create ? 'Trip link created.' : 'Trip link revoked.')
      reload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Could not update the trip link.')
    } finally {
      setBusy(false)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Trip link copied.')
    } catch {
      setNotice('Select the link to copy it manually.')
    }
  }

  if (isLoading) return <p role="status" className="md-body-small md-on-surface-variant">Checking trip link…</p>
  if (error) return <p role="alert" className={styles.errorAlert}>{error.message} <Button variant="tonal" onClick={reload}>Retry</Button></p>

  const controls = <div className={styles.actions}>
    {url && <Badge tone="accent" icon={Link2}>Trip link active</Badge>}
    <Button icon={Share2} variant={open ? 'outlined' : 'tonal'} aria-expanded={open} disabled={busy}
      onClick={() => {
        setOpen(!open)
        setConfirming(false)
        setNotice('')
        setPreview(false)
      }}>
      {open ? 'Close trip sharing' : url ? 'Manage trip link' : 'Share Entire Trip'}
    </Button>
  </div>

  if (!open) return controls
  return <>{controls}<Card>
    <section className={styles.form} aria-label="Trip sharing">
      <h3 className="md-title-medium">{url ? 'Your shared trip' : preview ? 'Trip preview' : 'Choose posts'}</h3>
      {notice && <p role="status" className={styles.statusNotice}>{notice}</p>}
      {failure && <p role="alert" className={styles.errorAlert}>{failure}</p>}
      {url ? <>
        <p className="md-body-medium">Anyone with this link can view the saved album without signing in. Revoke it to share a new selection.</p>
        <TextField label="Trip link" readOnly value={url} onChange={() => undefined} onFocus={e => e.currentTarget.select()} />
        <div className={styles.actions}>
          <Button variant="filled" icon={Copy} onClick={copyLink}>Copy trip link</Button>
          <a href={url} target="_blank" rel="noopener noreferrer">Open shared trip</a>
          {!confirming && <Button variant="outlined" onClick={() => setConfirming(true)}>Revoke trip link</Button>}
        </div>
        {confirming && <div className={styles.actions}>
          <p className="md-body-small md-on-surface-variant">This link will stop working for everyone. Single-post links stay active.</p>
          <Button variant="tonal" loading={busy} onClick={() => changeLink(false)}>Confirm revocation</Button>
          <Button variant="text" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
        </div>}
      </> : <>
        <p className="md-body-medium">{preview ? 'Anyone with the link can view these posts without signing in. Later edits and new posts stay out of this album.'
          : 'Only public posts are preselected. Choose which posts to share.'}</p>
        {privateCount > 0 && <p role="status" className={styles.mismatchBanner}>
          <span><TriangleAlert size={16} aria-hidden="true" /> <strong>{pluralize(privateCount, 'non-public post')} selected.</strong>{' '}
            Anyone with this link can view the selected photos and captions. Notes and budgets stay private.</span>
        </p>}
        <p className="md-body-small md-on-surface-variant">Includes the journal title, posting dates (MYT), places, captions and photos. Private notes and budgets stay hidden. This does not publish to Moments.</p>
        <div className={styles.actions}>
          <strong className="md-title-small">{journal.title} · {pluralize(selected.length, 'post')} selected</strong>
          {!preview && <Button variant="text" onClick={() => setSelected(selected.length === entries.length ? [] : entries.map(e => e.entry_id))}>
            {selected.length === entries.length ? 'Clear all' : 'Select all'}
          </Button>}
        </div>
        <div key={String(preview)} className={styles.albumList}>
          {visible.map((entry, index) => {
            const id = entry.entry_id
            const date = postedDay(entry.created_at)
            const photos = entry.photo_paths.filter(path => /^\/api\/journal\/photos\/[0-9a-f]{32}$/.test(path))
            const place = entry.place_name || 'Travel post'
            return <div key={id}>
              {(!index || date !== postedDay(visible[index - 1].created_at)) && <h4 className={`md-title-small ${styles.albumDate}`}>{date}</h4>}
              {preview ? <article className={styles.albumItem}>
                <strong className="md-title-small">{place}</strong>
                <div className={styles.photoGrid}>{photos.map((path, i) =>
                  <img key={path} src={path} loading="lazy" className={styles.photoThumb} alt={`Travel photo ${i + 1}`} />)}</div>
                <p className={styles.content}>{entry.text}</p>
              </article> : <label className={styles.albumRow}>
                <input type="checkbox" checked={selected.includes(id)} onChange={e => setSelected(
                  e.target.checked ? [...selected, id] : selected.filter(value => value !== id),
                )} />
                {photos.length > 0 && <img src={photos[0]} alt="" loading="lazy" />}
                <span><strong>{place}</strong> · {pluralize(photos.length, 'photo')}
                  {!entry.public_moment && (entry.in_moments ? ' · Restricted' : ' · Private')}
                  <span className="md-body-small md-on-surface-variant">{entry.text}</span>
                </span>
              </label>}
            </div>
          })}
        </div>
        <div className={styles.actions}>
          {preview ? <>
            <Button variant="filled" icon={Link2} loading={busy} onClick={() => changeLink(true)}>Create trip link</Button>
            <Button variant="outlined" disabled={busy} onClick={() => setPreview(false)}>Change selection</Button>
          </> : <Button variant="filled" disabled={!selected.length} onClick={() => { setPreview(true); setNotice('') }}>Preview trip</Button>}
        </div>
      </>}
    </section>
  </Card></>
}
