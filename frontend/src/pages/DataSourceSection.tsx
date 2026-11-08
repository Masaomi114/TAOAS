import { useId, useState, type FormEvent } from 'react'
import { CircleAlert, CircleCheck, KeyRound, PlugZap, TriangleAlert } from 'lucide-react'
import {
  ApiError,
  apiPatch,
  apiPost,
  type ConnectionTestResult,
  type DataSourceRead,
  type DataSourceUpdate,
} from '../api/client'
import { Badge, Button, GroupedList, SegmentedControl, TextField } from '../components'
import { formatDateTime } from '../lib/format'
import styles from './DataSourcesPage.module.css'

/** Up to this many providers use a SegmentedControl; more use a select. */
const MAX_SEGMENTS = 3

/** Words for where the current provider comes from. */
const VALUE_SOURCE_LABELS: Record<DataSourceRead['value_source'], string> = {
  settings: 'Saved here',
  environment: 'From .env',
  default: 'Default',
}

const VALUE_SOURCE_DESCRIPTIONS: Record<DataSourceRead['value_source'], string> = {
  settings: 'Chosen on this page',
  environment: 'Set in backend/.env',
  default: 'Nothing chosen yet, so mock data is used',
}

/** The latest test, from the list (last_test) or from a test just run here. */
interface TestOutcome {
  ok: boolean
  message: string
  testedAt: string | null
  sampleSummary: string | null
}

/** A readable message for any error thrown by the api client. */
function messageOf(error: unknown, field?: string): string {
  if (error instanceof ApiError) {
    const fieldMessages = field ? error.fieldErrors[field] : undefined
    return fieldMessages ? fieldMessages.join(' ') : error.message
  }
  return 'Something went wrong. Please try again.'
}

interface DataSourceSectionProps {
  /** One service from GET /api/datasources. */
  initialService: DataSourceRead
}

/**
 * One service (weather, places, news, routes) on the Data Sources page:
 * provider picker, API key row and "Test connection".
 *
 * API keys are write-only: the typed key is sent once and cleared from
 * state immediately. The page only ever shows the hint, e.g. "••••3f9a".
 */
export function DataSourceSection({ initialService }: DataSourceSectionProps) {
  const [service, setService] = useState(initialService)
  const [pendingProvider, setPendingProvider] = useState<string | null>(null)
  const [providerError, setProviderError] = useState<string | null>(null)

  const [isEditingKey, setIsEditingKey] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')
  const [isSavingKey, setIsSavingKey] = useState(false)
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false)
  const [keyError, setKeyError] = useState<string | null>(null)

  const [isTesting, setIsTesting] = useState(false)
  // A test run on this page; replaces service.last_test until the next change.
  const [latestTest, setLatestTest] = useState<TestOutcome | null>(null)

  const selectId = useId()

  /**
   * Send a PATCH and show the saved result. Throws ApiError on failure.
   * Fields left out are not changed (clear_api_key defaults to false on the backend).
   */
  async function saveChange(body: Partial<DataSourceUpdate>) {
    const updated = await apiPatch<DataSourceRead, Partial<DataSourceUpdate>>(
      `/api/datasources/${service.service}`,
      body,
    )
    setService(updated)
    // The backend clears the old test result when the setting changes.
    setLatestTest(null)
  }

  async function changeProvider(provider: string) {
    if (provider === service.provider || pendingProvider !== null) {
      return
    }
    setPendingProvider(provider)
    setProviderError(null)
    try {
      await saveChange({ provider })
    } catch (error) {
      setProviderError(messageOf(error, 'provider'))
    } finally {
      setPendingProvider(null)
    }
  }

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const apiKey = keyDraft.trim()
    if (apiKey === '') {
      setKeyError('Enter the API key first.')
      return
    }
    // Clear the key from state at once: it is sent once and never kept.
    setKeyDraft('')
    setIsSavingKey(true)
    setKeyError(null)
    try {
      await saveChange({ api_key: apiKey })
      setIsEditingKey(false)
    } catch (error) {
      setKeyError(messageOf(error, 'api_key'))
    } finally {
      setIsSavingKey(false)
    }
  }

  function cancelKeyEdit() {
    setKeyDraft('')
    setIsEditingKey(false)
    setKeyError(null)
  }

  async function removeKey() {
    setIsSavingKey(true)
    setKeyError(null)
    try {
      await saveChange({ clear_api_key: true })
      setIsConfirmingRemove(false)
    } catch (error) {
      setKeyError(messageOf(error, 'clear_api_key'))
    } finally {
      setIsSavingKey(false)
    }
  }

  async function testConnection() {
    setIsTesting(true)
    try {
      const result = await apiPost<ConnectionTestResult, undefined>(
        `/api/datasources/${service.service}/test`,
        undefined,
      )
      setLatestTest({
        ok: result.ok,
        message: result.message,
        testedAt: result.tested_at,
        sampleSummary: result.sample_summary,
      })
    } catch (error) {
      // Even a network failure only shows a message; the page keeps working.
      setLatestTest({ ok: false, message: messageOf(error), testedAt: null, sampleSummary: null })
    } finally {
      setIsTesting(false)
    }
  }

  const shownProvider = pendingProvider ?? service.provider
  const comingSoon = service.providers.filter((option) => !option.implemented)
  const keyProviders = service.providers.filter((option) => option.requires_api_key)
  const shownTest: TestOutcome | null =
    latestTest ??
    (service.last_test
      ? {
          ok: service.last_test.ok,
          message: service.last_test.message,
          testedAt: service.last_test.tested_at,
          sampleSummary: null,
        }
      : null)

  return (
    <GroupedList as="div" header={service.display_name} footer={service.description}>
      {/* ---------- Provider ---------- */}
      <div className={styles.block}>
        <div className={styles.blockHeader}>
          {service.providers.length > MAX_SEGMENTS ? (
            <label htmlFor={selectId} className={styles.blockTitle}>
              Provider
            </label>
          ) : (
            <span className={styles.blockTitle}>Provider</span>
          )}
          <Badge title={VALUE_SOURCE_DESCRIPTIONS[service.value_source]}>
            {VALUE_SOURCE_LABELS[service.value_source]}
          </Badge>
        </div>

        {service.providers.length > MAX_SEGMENTS ? (
          <select
            id={selectId}
            className={styles.select}
            value={shownProvider}
            disabled={pendingProvider !== null}
            onChange={(event) => changeProvider(event.target.value)}
          >
            {service.providers.map((option) => (
              <option key={option.id} value={option.id} disabled={!option.implemented}>
                {option.implemented ? option.display_name : `${option.display_name} (Coming soon)`}
              </option>
            ))}
          </select>
        ) : (
          <SegmentedControl
            ariaLabel={`${service.display_name} provider`}
            fullWidth
            value={shownProvider}
            onChange={changeProvider}
            options={service.providers.map((option) => ({
              value: option.id,
              label: option.display_name,
              disabled: !option.implemented,
              description: option.implemented ? undefined : 'Coming soon',
            }))}
          />
        )}

        {comingSoon.length > 0 && (
          <p className={styles.note}>
            Coming soon: {comingSoon.map((option) => option.display_name).join(', ')}
          </p>
        )}
        {providerError && (
          <p className={styles.errorText} role="alert">
            <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{providerError}</span>
          </p>
        )}
      </div>

      {/* ---------- Warning from the backend (e.g. unknown provider in .env) ---------- */}
      {service.warning && (
        <div className={styles.block}>
          <p className={styles.warningText}>
            <TriangleAlert size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>{service.warning}</span>
          </p>
        </div>
      )}

      {/* ---------- API key ---------- */}
      {service.uses_api_key && (
        <div className={styles.block}>
          <div className={styles.keyRow}>
            <span className={styles.keyIcon} aria-hidden="true">
              <KeyRound size={16} strokeWidth={1.75} />
            </span>
            <div className={styles.keyText}>
              <span className={styles.blockTitle}>API key</span>
              <span className={styles.keyValue}>
                {service.api_key_set ? (
                  <>
                    <span className={styles.hint}>{service.api_key_hint ?? 'Saved'}</span>
                    {service.api_key_source === 'environment' && <Badge>From .env</Badge>}
                  </>
                ) : (
                  'Not set'
                )}
              </span>
            </div>
            {!isEditingKey && !isConfirmingRemove && (
              <div className={styles.keyActions}>
                <Button
                  variant="plain"
                  size="small"
                  disabled={!service.can_save_api_key}
                  onClick={() => {
                    setKeyError(null)
                    setIsEditingKey(true)
                  }}
                >
                  {service.api_key_source === 'settings' ? 'Replace key' : 'Add key'}
                </Button>
                {service.api_key_source === 'settings' && (
                  <Button
                    variant="plain"
                    size="small"
                    className={styles.dangerButton}
                    onClick={() => {
                      setKeyError(null)
                      setIsConfirmingRemove(true)
                    }}
                  >
                    Remove key
                  </Button>
                )}
              </div>
            )}
          </div>

          <p className={styles.note}>
            Used by {keyProviders.map((option) => option.display_name).join(', ')}. Keys are stored
            encrypted and never shown again.
          </p>
          {!service.can_save_api_key && (
            <p className={styles.note}>
              To save keys here, set SETTINGS_ENCRYPTION_KEY in backend/.env and restart the backend (see
              backend/README.md).
            </p>
          )}

          {isEditingKey && (
            <form className={styles.keyForm} onSubmit={saveKey} autoComplete="off">
              <TextField
                label={`New ${service.display_name} API key`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={keyDraft}
                onChange={setKeyDraft}
                hint="Paste the key. It is sent once and cleared from this page."
              />
              <div className={styles.formActions}>
                <Button variant="plain" size="small" onClick={cancelKeyEdit}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="small" loading={isSavingKey}>
                  Save key
                </Button>
              </div>
            </form>
          )}

          {isConfirmingRemove && (
            <div className={styles.confirm} role="group" aria-label="Confirm removing the API key">
              <p>Remove the saved {service.display_name} API key?</p>
              <div className={styles.formActions}>
                <Button variant="plain" size="small" onClick={() => setIsConfirmingRemove(false)}>
                  Cancel
                </Button>
                <Button
                  variant="secondary"
                  size="small"
                  className={styles.dangerButton}
                  loading={isSavingKey}
                  onClick={removeKey}
                >
                  Remove
                </Button>
              </div>
            </div>
          )}

          {keyError && (
            <p className={styles.errorText} role="alert">
              <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{keyError}</span>
            </p>
          )}
        </div>
      )}

      {/* ---------- Test connection ---------- */}
      <div className={styles.block}>
        <div className={styles.testRow}>
          <div className={styles.testStatus} aria-live="polite">
            {shownTest === null && <p className={styles.note}>Not tested yet</p>}
            {shownTest?.ok === true && (
              <p className={styles.successText}>
                <CircleCheck size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>{shownTest.message}</span>
              </p>
            )}
            {shownTest?.ok === false && (
              <p className={styles.dangerText}>
                <CircleAlert size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>{shownTest.message}</span>
              </p>
            )}
            {shownTest?.sampleSummary && <p className={styles.sample}>{shownTest.sampleSummary}</p>}
            {shownTest?.testedAt && (
              <p className={styles.note}>
                Tested <time dateTime={shownTest.testedAt}>{formatDateTime(shownTest.testedAt)}</time>
              </p>
            )}
          </div>
          <Button variant="secondary" size="small" icon={PlugZap} loading={isTesting} onClick={testConnection}>
            Test connection
          </Button>
        </div>
      </div>
    </GroupedList>
  )
}
