import { useId, useRef, useState } from 'react'
import { apiPost, type Schemas } from '../../api/client'
import { Button, EstimatedBadge, SourceInfo, UnavailableValue } from '../../components'
import styles from './DestinationChatPage.module.css'
import { AnalysisStatus } from './AnalysisStatus'

type Result = Schemas['DestinationComparison']
type Props = {
  analysis: Schemas['DestinationConsultResponse']
  language: 'en' | 'zh'
  onApply?: (destination: string) => Promise<void>
}

/** Comparing is read-only. Only a confirmed choice can update a saved trip. */
export function DestinationComparison({ analysis, language, onApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [choice, setChoice] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  async function confirmChoice() {
    if (!onApply || !choice || saving) return
    setSaving(true)
    setFailed(false)
    try {
      await onApply(choice)
      dialog.current?.close()
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  const [state, setState] = useState<'idle' | 'kept' | 'loading' | 'failed' | 'results'>('idle')
  const [result, setResult] = useState<Result>()
  const t = (en: string, zh: string) => language === 'zh' ? zh : en
  const trip = analysis.trip_info
  const goals = analysis.goal_analyses ?? []
  const factors = analysis.factor_analyses ?? []
  const busy = state === 'loading'

  async function compare() {
    if (result) {
      setState('results')
      return
    }
    setState('loading')
    try {
      const response = await apiPost<Result, Schemas['DestinationAlternativePlanRequest']>(
        '/api/destination/consult/compare',
        { trip_info: trip, goal_analyses: goals, factor_analyses: factors, allow_destination_changes: true, language },
      )
      setResult(response)
      setState('results')
    } catch {
      setState('failed')
    }
  }

  if (analysis.overall_score == null || !goals.length) {
    return <UnavailableValue value={null} status="unavailable" reason={t('No score to compare.', '暂无可比较的分数。')} />
  }
  if (!trip?.destination || !trip.start_date || !trip.end_date) {
    return <p>{t('Include the destination and travel dates to compare places.', '需要目的地和出行日期才能比较。')}</p>
  }

  return <section className={styles.suggestion} aria-label={t('Destination comparison', '目的地比较')}>
    {state === 'idle' && (analysis.overall_score <= 60 || goals.some((goal) =>
      goal.status === 'scored' && goal.score != null && goal.score <= 60
    )) && <strong className="md-title-medium">
      {t('Keep your goals and compare other destinations?', '保留旅行目标，看看其他目的地吗？')}
    </strong>}
    <div className={styles.suggestionActions}>
      <Button variant="tonal" disabled={busy || state === 'kept'} onClick={() => setState('kept')}>
        {t('Keep current plan', '保留当前方案')}
      </Button>
      {state !== 'results' && <Button variant="filled" loading={busy} disabled={busy} onClick={() => void compare()}>
        {state === 'failed' ? t('Retry comparison', '重新比较') : t('Compare destinations', '推荐其他目的地')}
      </Button>}
    </div>
    {busy && (language === 'en'
      ? <AnalysisStatus initial="Comparing the same dates and goals…" />
      : <span role="status">正在按原日期和目标比较…</span>)}
    {state === 'failed' && <span role="alert">{t('Comparison failed. Your original analysis is unchanged.', '比较失败，已保留原分析。')}</span>}
    {state === 'results' && result && <>
      <div className={styles.scoreHeading}>
        <strong>{trip.destination} · {t('Original', '原目的地')}</strong>
        <UnavailableValue value={result.original_score} status={result.original_score_status} format={(score) => String(score) + ' / 100'} />
      </div>
      {result.original_score != null && (result.ranked.length ? <>
        <ol className={`${styles.scoreList} ${styles.ranking}`}>
          {result.ranked.map((row, index) => <li key={row.destination}>
            <div className={styles.scoreHeading}>
              <strong className="md-title-medium">{index + 1}. {row.destination}</strong>
              <span>{row.score} (+{(row.score - result.original_score!).toFixed(2)})</span>
            </div>
            {row.goals.map((goal, i) => {
              const before = goals[i]?.score
              if (before == null || goal.score == null || goal.score === before) return null
              return <p key={goal.goal}><strong>{goal.goal} · {before} → {goal.score}</strong> {goal.explanation}</p>
            })}
            {row.factors.map((factor) => {
              const before = factors.find((f) => f.name === factor.name)?.score
              if (before == null || factor.score == null || factor.score === before) return null
              return <div key={factor.name}>
                <strong>{factor.name === 'weather' ? t('Weather', '天气') : t('Current affairs', '时事')} · {before} → {factor.score}</strong>
                <p>{factor.explanation}</p>
                <SourceInfo source={factor.source} retrievedAt={factor.retrieved_at} />
                <EstimatedBadge isEstimate={factor.is_estimate} source={factor.source} />
              </div>
            })}
            {onApply && <div>
              <Button variant="outlined" onClick={() => {
                setChoice(row.destination)
                setFailed(false)
                dialog.current?.showModal()
              }}>{t(`Choose ${row.destination}`, `选择 ${row.destination}`)}</Button>
            </div>}
          </li>)}
        </ol>
        {onApply && <dialog ref={dialog} aria-labelledby={titleId} className={styles.changeDialog}
          onCancel={(event) => { if (saving) event.preventDefault() }}>
          <h2 className="md-headline-small" id={titleId}>{t('Change destination?', '确认更换目的地？')}</h2>
          <p className="md-title-medium">{trip.destination} → {choice}</p>
          <p>{t('Dates, goals and budget limit stay the same. Recalculate any budget estimate and regenerate any existing itinerary.',
            '日期、目标和预算上限不变。已有的预算估算需要重新计算，每日行程需要重新生成。')}</p>
          {failed && <p role="alert">{t('Could not confirm the update. Please try again.', '未能确认更新，请重试。')}</p>}
          <div className={styles.suggestionActions}>
            <Button variant="text" disabled={saving} onClick={() => dialog.current?.close()}>{t('Cancel', '取消')}</Button>
            <Button variant="filled" disabled={saving} loading={saving} onClick={() => void confirmChoice()}>
              {t('Confirm change', '确认更换')}
            </Button>
          </div>
        </dialog>}
        <div><EstimatedBadge isEstimate={result.is_estimate} source={result.source} />
          <SourceInfo source={result.source} retrievedAt={result.retrieved_at} />
        </div>
        <span className="md-body-small">{t('Higher scores reflect your goals and do not guarantee safety or suitability.', '高分表示与目标更匹配，不能保证安全或一定适合。')}</span>
      </> : <span role="status">{result.compared_count === 0 && result.skipped_count > 0
        ? t('Insufficient data to compare destinations.', '暂无足够数据比较目的地。')
        : t('No better alternative found.', '未找到得分更高的目的地。')}</span>)}
      {result.skipped_count > 0 && result.compared_count > 0 && <span className="md-body-small">
        {t(`Skipped ${result.skipped_count} places with insufficient data.`, `已跳过 ${result.skipped_count} 个数据不足的目的地。`)}
      </span>}
    </>}
  </section>
}
