import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ItineraryVersionPage } from '../../api/client'
import { VersionHistory } from './VersionHistory'

function page(versions: number[], nextCursor: string | null): ItineraryVersionPage {
  return {
    items: versions.map((version) => ({
      trip_id: 7,
      version,
      generated_at: '2026-10-30T08:00:00Z',
      is_current: version === 3,
      change_kind: version === 1 ? 'generated' : 'item_updated',
    })),
    next_cursor: nextCursor,
    has_more: nextCursor !== null,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('VersionHistory', () => {
  it('lists versions, loads older ones and opens an old version', async () => {
    const fetchMock = vi.fn(async (path: string) => {
      const body = path.includes('cursor=next') ? page([1], null) : page([3, 2], 'next')
      return new Response(JSON.stringify(body), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const onSelect = vi.fn()
    render(<VersionHistory tripId={7} currentVersion={3} selectedVersion={null} onSelect={onSelect} />)

    expect(await screen.findByText(/Version 3 · Edited/)).toBeInTheDocument()
    expect(screen.getByText('Current')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show older versions' }))
    expect(await screen.findByText(/Version 1 · Generated/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show older versions' })).not.toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'View' })[0])
    expect(onSelect).toHaveBeenCalledWith(2)
  })

  it('offers to go back to the current version while viewing an old one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(page([3, 2], null)), { status: 200 })))
    const onSelect = vi.fn()
    render(<VersionHistory tripId={7} currentVersion={3} selectedVersion={2} onSelect={onSelect} />)
    fireEvent.click(await screen.findByRole('button', { name: 'View' }))
    expect(onSelect).toHaveBeenCalledWith(null)
  })
})
