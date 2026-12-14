import { useState } from 'react'
import { Copy, Link2 } from 'lucide-react'
import { apiDelete, apiGet, apiPost, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, TextField } from '../../components'
import styles from './JournalPage.module.css'

type PostShareLink = Schemas['PostShareLink']

export function JournalShareLink({ postId, onShareStatusChange }: { postId: number; onShareStatusChange?: (active: boolean) => void }) {
  const path = `/api/journal/entries/${postId}/share-link` as const
  const { data, error, isLoading, reload } = useApi(path, () => apiGet<PostShareLink>(path))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')

  async function changeShare(create: boolean) {
    setBusy(true)
    setMessage('')
    setActionError('')
    try {
      if (create) await apiPost<PostShareLink>(path, undefined)
      else await apiDelete(path)
      onShareStatusChange?.(create)
      setMessage(create ? 'Share link created.' : 'Share link revoked.')
      reload()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update the share link.')
    } finally {
      setBusy(false)
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setMessage('Share link copied.')
    } catch {
      setMessage('Select the link and copy it manually.')
    }
  }

  if (isLoading) return <p role="status">Loading share link…</p>
  if (error) return <p role="alert">{error.message} <Button size="small" onClick={reload}>Retry</Button></p>

  const url = data?.url ? new URL(data.url, window.location.origin).href : ''

  return (
    <div className={styles.form}>
      {message && <p role="status" className="text-footnote">{message}</p>}
      {actionError && <p role="alert">{actionError}</p>}
      {url ? (
        <>
          <TextField label="Share link" readOnly value={url} onChange={() => undefined} onFocus={(event) => event.currentTarget.select()} />
          <div className={styles.actions}>
            <Button icon={Copy} size="small" disabled={busy} onClick={() => copyLink(url)}>Copy share link</Button>
            <a href={url} target="_blank" rel="noopener noreferrer">Open shared post</a>
            <Button size="small" loading={busy} onClick={() => changeShare(false)}>Revoke link</Button>
          </div>
        </>
      ) : (
        <div className={styles.actions}>
          <Button icon={Link2} size="small" loading={busy} onClick={() => changeShare(true)}>Create share link</Button>
          <p className="text-footnote text-secondary">Anyone with the link can view this post.</p>
        </div>
      )}
    </div>
  )
}
