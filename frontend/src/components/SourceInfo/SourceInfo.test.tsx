import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SourceInfo } from './SourceInfo'

describe('SourceInfo', () => {
  it('shows the source and the retrieved time', () => {
    const { container } = render(<SourceInfo source="Open-Meteo" retrievedAt="2026-10-30T08:00:00Z" />)
    // Tests run with TZ=UTC (see vite.config.ts), so the time is predictable.
    // The visible text is "Open-Meteo · 30 Oct 2026, 08:00"; screen readers also hear "Source" and "Retrieved".
    expect(container).toHaveTextContent('Source: Open-Meteo · Retrieved 30 Oct 2026, 08:00')
    expect(screen.getByText('Open-Meteo')).toBeInTheDocument()
    expect(container.querySelector('time')).toHaveAttribute('dateTime', '2026-10-30T08:00:00Z')
    expect(container).toHaveTextContent('Retrieved')
  })

  it('prefers published_at for news', () => {
    const { container } = render(
      <SourceInfo source="The Star" publishedAt="2026-10-28T10:30:00Z" retrievedAt="2026-10-30T08:00:00Z" />,
    )
    expect(container).toHaveTextContent('Published')
    expect(container).toHaveTextContent('28 Oct 2026, 10:30')
  })

  it('says when the source is unknown', () => {
    render(<SourceInfo source={null} />)
    expect(screen.getByText('Unknown source')).toBeInTheDocument()
  })
})
