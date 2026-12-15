import { describe, expect, it } from 'vitest'
import {
  acceptSuggestion,
  clearDraft,
  consumeDraft,
  createDraft,
  dismissSuggestion,
  draftErrors,
  fillEmpty,
  mergeSuggestion,
  selectDestination,
  setManual,
} from './tripDraft'

const fresh = () => createDraft('d1', 41)

describe('createDraft', () => {
  it('starts with replaceable defaults and an empty budget', () => {
    const draft = fresh()
    expect(draft.values.travellers).toBe('1')
    expect(draft.values.currency).toBe('MYR')
    expect(draft.values.budget).toBe('')
    expect(draft.meta.travellers).toEqual({ source: 'default', seq: 0 })
    expect(draft.ownerId).toBe(41)
    expect(draft.revision).toBe(0)
  })
})

describe('setManual', () => {
  it('records the value, the source and the revision', () => {
    const draft = setManual(fresh(), 'origin', 'Kuala Lumpur')
    expect(draft.values.origin).toBe('Kuala Lumpur')
    expect(draft.meta.origin).toEqual({ source: 'manual', seq: 1 })
    expect(draft.revision).toBe(1)
  })

  it('keeps an explicit 0 budget apart from an empty one', () => {
    const zero = setManual(fresh(), 'budget', '0')
    expect(zero.values.budget).toBe('0')
    const cleared = setManual(zero, 'budget', '')
    expect(cleared.values.budget).toBe('')
    expect(cleared.meta.budget.source).toBe('manual')
  })

  it('drops the catalogue choice when the destination is typed by hand', () => {
    const picked = selectDestination(fresh(), 'Penang')
    expect(picked.selectedDestination).toBe('Penang')
    expect(picked.values.destination).toBe('Penang')
    expect(setManual(picked, 'destination', 'Pen').selectedDestination).toBeNull()
  })
})

describe('fillEmpty', () => {
  it('fills only empty fields the user never touched', () => {
    let draft = setManual(fresh(), 'origin', 'Ipoh')
    draft = setManual(draft, 'budget', '')
    draft = fillEmpty(draft, { origin: 'Kuala Lumpur', destination: 'Penang', budget: '1200', travellers: '3' })
    expect(draft.values.origin).toBe('Ipoh')
    expect(draft.values.destination).toBe('Penang')
    // Cleared by hand: stays empty.
    expect(draft.values.budget).toBe('')
    // "1" is a default value, not empty: fillEmpty leaves it.
    expect(draft.values.travellers).toBe('1')
  })

  it('returns the same draft when nothing changes', () => {
    const draft = setManual(fresh(), 'origin', 'Ipoh')
    expect(fillEmpty(draft, { origin: 'Kuala Lumpur' })).toBe(draft)
  })
})

describe('mergeSuggestion', () => {
  it('fills empty fields and replaces defaults', () => {
    const draft = mergeSuggestion(fresh(), { destination: 'Penang', travellers: '2', currency: 'SGD' }, 0)
    expect(draft.values).toMatchObject({ destination: 'Penang', travellers: '2', currency: 'SGD' })
    expect(draft.meta.travellers.source).toBe('assistant')
  })

  it('never overwrites a manual value; a different one waits as a suggestion', () => {
    let draft = setManual(fresh(), 'travellers', '3')
    draft = mergeSuggestion(draft, { travellers: '2' }, draft.revision)
    expect(draft.values.travellers).toBe('3')
    expect(draft.suggestions).toEqual({ travellers: '2' })
  })

  it('does not refill a field the user cleared', () => {
    let draft = mergeSuggestion(fresh(), { budget: '1200' }, 0)
    const sentAt = draft.revision
    draft = setManual(draft, 'budget', '')
    draft = mergeSuggestion(draft, { budget: '1200' }, sentAt)
    expect(draft.values.budget).toBe('')
    expect(draft.meta.budget.source).toBe('manual')
  })

  it('updates its own earlier value but ignores a reply older than that value', () => {
    let draft = mergeSuggestion(fresh(), { budget: '800' }, 0)
    const firstSent = 0
    draft = mergeSuggestion(draft, { budget: '1000' }, draft.revision)
    expect(draft.values.budget).toBe('1000')
    // A reply to an earlier message arrives late.
    const late = mergeSuggestion(draft, { budget: '500' }, firstSent)
    expect(late.values.budget).toBe('1000')
  })

  it('never clears a field with an empty value', () => {
    let draft = mergeSuggestion(fresh(), { origin: 'Kuala Lumpur' }, 0)
    draft = mergeSuggestion(draft, { origin: '' }, draft.revision)
    expect(draft.values.origin).toBe('Kuala Lumpur')
  })

  it('ignores replies sent before the draft was cleared', () => {
    let draft = setManual(fresh(), 'origin', 'Ipoh')
    const sentAt = draft.revision
    draft = clearDraft(draft)
    expect(draft.values.origin).toBe('')
    expect(mergeSuggestion(draft, { origin: 'Kuala Lumpur' }, sentAt)).toBe(draft)
    expect(mergeSuggestion(draft, { origin: 'Kuala Lumpur' }, draft.revision).values.origin).toBe('Kuala Lumpur')
  })
})

describe('accepting and dismissing suggestions', () => {
  it('turns an accepted suggestion into a manual value', () => {
    let draft = setManual(fresh(), 'travellers', '3')
    draft = mergeSuggestion(draft, { travellers: '2' }, draft.revision)
    draft = acceptSuggestion(draft, 'travellers')
    expect(draft.values.travellers).toBe('2')
    expect(draft.meta.travellers.source).toBe('manual')
    expect(draft.suggestions).toEqual({})
  })

  it('keeps the user value when a suggestion is dismissed', () => {
    let draft = setManual(fresh(), 'travellers', '3')
    draft = mergeSuggestion(draft, { travellers: '2' }, draft.revision)
    draft = dismissSuggestion(draft, 'travellers')
    expect(draft.values.travellers).toBe('3')
    expect(draft.suggestions).toEqual({})
  })
})

describe('consumeDraft', () => {
  it('locks the draft against every later change', () => {
    const consumed = consumeDraft(setManual(fresh(), 'origin', 'Ipoh'))
    expect(consumed.consumed).toBe(true)
    expect(setManual(consumed, 'origin', 'X')).toBe(consumed)
    expect(mergeSuggestion(consumed, { destination: 'Penang' }, 99)).toBe(consumed)
    expect(fillEmpty(consumed, { destination: 'Penang' })).toBe(consumed)
    expect(clearDraft(consumed)).toBe(consumed)
  })
})

describe('draftErrors', () => {
  it('reports an end date before the start date without swapping them', () => {
    let draft = setManual(fresh(), 'start_date', '2026-12-20')
    draft = setManual(draft, 'end_date', '2026-12-18')
    expect(draftErrors(draft.values)).toEqual({ end_date: 'The end date must be on or after the start date.' })
    expect(draft.values.start_date).toBe('2026-12-20')
    expect(draft.values.end_date).toBe('2026-12-18')
  })

  it('checks travellers and budget numbers but allows a 0 budget', () => {
    let draft = setManual(fresh(), 'travellers', '0')
    draft = setManual(draft, 'budget', '-5')
    expect(Object.keys(draftErrors(draft.values)).sort()).toEqual(['budget', 'travellers'])
    expect(draftErrors(setManual(fresh(), 'budget', '0').values)).toEqual({})
  })
})
