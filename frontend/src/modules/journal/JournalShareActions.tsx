import { useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { Button, TextArea } from '../../components'
import { JournalShareLink } from './JournalShareLink'
import styles from './JournalPage.module.css'

type ShareActionsProps = {
  postId: number
  text: string
  place: string | null | undefined
  photos: string[]
  onShareStatusChange?: (active: boolean) => void
}

export function JournalShareActions({ postId, text, place, photos, onShareStatusChange }: ShareActionsProps) {
  const [opened, setOpened] = useState(false)
  const [caption, setCaption] = useState(() => text.trim() || place?.trim() || '')
  const [copyResult, setCopyResult] = useState<'copied' | 'manual'>()

  async function copyCaption() {
    if (!caption.trim()) return
    try {
      await navigator.clipboard.writeText(caption.trim())
      setCopyResult('copied')
    } catch {
      setCopyResult('manual')
    }
  }

  return (
    <details className={styles.shareActions} onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary className="text-headline">Share</summary>
      <div className={styles.form}>
        <TextArea
          label="Social media caption"
          value={caption}
          rows={2}
          onChange={(value) => {
            setCaption(value)
            setCopyResult(undefined)
          }}
          hint={copyResult === 'manual'
            ? 'Select the caption and copy it with Ctrl+C or your device’s copy command.'
            : 'Changes here apply only to the text you copy.'}
        />
        <div className={styles.actions}>
          <Button icon={Copy} size="small" onClick={copyCaption} disabled={!caption.trim()}>Copy caption</Button>
          {copyResult === 'copied' && <p role="status" className="text-footnote">Caption copied.</p>}
        </div>
        {photos.length > 0 && (
          <ul className={styles.actions} aria-label="Photo downloads">
            {photos.length > 1 && (
              <li>
                <a className={styles.photoDownload} href={`/api/journal/entries/${postId}/photos.zip`} download={`taoas-post-${postId}-photos.zip`}>
                  <Download size={16} aria-hidden="true" />
                  Download all
                </a>
              </li>
            )}
            {photos.map((photo, index) => (
              <li key={photo}>
                <a className={styles.photoDownload} href={photo} download={`taoas-post-${postId}-photo-${index + 1}.webp`}>
                  <Download size={16} aria-hidden="true" />
                  Download photo {index + 1}
                </a>
              </li>
            ))}
          </ul>
        )}
        {opened && <JournalShareLink postId={postId} onShareStatusChange={onShareStatusChange} />}
      </div>
    </details>
  )
}
