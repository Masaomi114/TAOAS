import { useRef, useState, type ChangeEvent } from 'react'
import { ArrowLeft, ArrowRight, ImagePlus } from 'lucide-react'
import { Button } from '../../components'
import styles from './JournalPage.module.css'

const MAX_PHOTOS = 9
const MAX_BYTES = 5 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('One of the selected photos could not be read.'))
    reader.readAsDataURL(file)
  })
}

export function PhotoPicker({
  photos,
  onChange,
  disabled,
  onBusy,
}: {
  photos: string[]
  onChange: (photos: string[]) => void
  disabled: boolean
  onBusy: (busy: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')

  function movePhoto(index: number, direction: -1 | 1) {
    const reordered = [...photos]
    const [photo] = reordered.splice(index, 1)
    reordered.splice(index + direction, 0, photo)
    onChange(reordered)
  }

  async function selectPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length) return
    setError('')
    if (photos.length + files.length > MAX_PHOTOS) {
      setError('Choose up to 9 photos per post.')
      return
    }
    if (files.some((file) => !TYPES.includes(file.type) || file.size > MAX_BYTES)) {
      setError('Choose JPEG, PNG or WebP photos up to 5 MB each.')
      return
    }
    onBusy(true)
    try {
      const selected = await Promise.all(files.map(readPhoto))
      onChange([...photos, ...selected])
    } catch {
      setError('One of the selected photos could not be read.')
    } finally {
      onBusy(false)
    }
  }

  return (
    <div className={styles.form}>
      <div className={styles.actions}>
        <Button
          variant="outlined"
          icon={ImagePlus}
          disabled={disabled || photos.length >= MAX_PHOTOS}
          onClick={() => input.current?.click()}
        >
          Add photos
        </Button>
        <span className={styles.statusNotice}>
          {photos.length} / {MAX_PHOTOS}
        </span>
        <input
          ref={input}
          hidden
          type="file"
          multiple
          accept={TYPES.join(',')}
          aria-label="Choose photos"
          onChange={selectPhotos}
          disabled={disabled}
        />
      </div>
      {error && <p role="alert" className={styles.errorAlert}>{error}</p>}
      {photos.length > 0 && (
        <ul className={photos.length === 1 ? styles.singlePhoto : styles.photoGrid} aria-label="Photo previews">
          {photos.map((photo, index) => (
            <li key={index} className={styles.photoDraft}>
              <figure className={styles.photoPreview}>
                <img
                  className={photos.length === 1 ? styles.photoLarge : styles.photoThumb}
                  src={photo}
                  alt={`Preview ${index + 1}`}
                />
                {index === 0 && <figcaption className={styles.coverLabel}>Cover</figcaption>}
              </figure>
              <div className={styles.photoControls}>
                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      className={styles.photoOrderButton}
                      aria-label={`Move photo ${index + 1} left`}
                      disabled={disabled || index === 0}
                      onClick={() => movePhoto(index, -1)}
                    >
                      <ArrowLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.photoOrderButton}
                      aria-label={`Move photo ${index + 1} right`}
                      disabled={disabled || index === photos.length - 1}
                      onClick={() => movePhoto(index, 1)}
                    >
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </>
                )}
                <Button
                  variant="text"
                  disabled={disabled}
                  onClick={() => onChange(photos.filter((_, photoIndex) => photoIndex !== index))}
                  aria-label={`Remove photo ${index + 1}`}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function PostPhotos({ photos }: { photos: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<number>()

  if (!photos.length) return null

  return (
    <>
      <ul className={photos.length === 1 ? styles.singlePhoto : styles.photoGrid} aria-label="Post photos">
        {photos.map((photo, index) => (
          <li key={photo}>
            <button
              type="button"
              className={styles.openPhoto}
              aria-label={`View photo ${index + 1}`}
              onClick={() => {
                setSelected(index)
                dialog.current?.showModal()
              }}
            >
              <img
                className={photos.length === 1 ? styles.photoLarge : styles.photoThumb}
                src={photo}
                alt={`Travel photo ${index + 1}`}
                loading="lazy"
              />
            </button>
          </li>
        ))}
      </ul>
      <dialog
        ref={dialog}
        className={styles.photoDialog}
        aria-label="Travel photo"
        onClose={() => setSelected(undefined)}
        onKeyDown={(event) => {
          if (selected === undefined) return
          if (event.key === 'ArrowLeft') {
            event.preventDefault()
            setSelected(Math.max(0, selected - 1))
          } else if (event.key === 'ArrowRight') {
            event.preventDefault()
            setSelected(Math.min(photos.length - 1, selected + 1))
          }
        }}
      >
        {selected !== undefined && photos[selected] && <img src={photos[selected]} alt="Full-size travel photo" />}
        <form method="dialog" className={styles.actions}>
          {selected !== undefined && photos.length > 1 && (
            <>
              <Button variant="tonal" icon={ArrowLeft} disabled={selected === 0} onClick={() => setSelected(selected - 1)}>
                Previous
              </Button>
              <span aria-live="polite">
                {selected + 1} / {photos.length}
              </span>
              <Button
                variant="tonal"
                icon={ArrowRight}
                disabled={selected === photos.length - 1}
                onClick={() => setSelected(selected + 1)}
              >
                Next
              </Button>
            </>
          )}
          <Button variant="filled" type="submit">
            Close
          </Button>
        </form>
      </dialog>
    </>
  )
}
