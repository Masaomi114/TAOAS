import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataSourcesPage } from './DataSourcesPage'
import { fakeBackend, geocoding, news, weather } from './dataSourcesTestData'

function renderPage() {
  return render(
    <MemoryRouter>
      <DataSourcesPage />
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('DataSourcesPage', () => {
  it('shows one section per service from the API', async () => {
    fakeBackend(() => ({ status: 200, body: [weather, geocoding, news] }))
    renderPage()

    expect(screen.getByRole('heading', { level: 1, name: 'Data Sources' })).toBeInTheDocument()
    expect(screen.getByText(/Changes apply to the next request right away/)).toBeInTheDocument()

    expect(await screen.findByRole('heading', { name: 'Weather' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Places' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'News' })).toBeInTheDocument()

    const weatherPicker = screen.getByRole('radiogroup', { name: 'Weather provider' })
    expect(within(weatherPicker).getByRole('radio', { name: 'Mock data' })).toHaveAttribute('aria-checked', 'true')
    expect(within(weatherPicker).getByRole('radio', { name: 'OpenWeather, Coming soon' })).toBeDisabled()
    expect(screen.getByText('Coming soon: OpenWeather')).toBeInTheDocument()

    // Where each value comes from.
    expect(screen.getAllByText('Default')).toHaveLength(2)
    expect(screen.getByText('From .env')).toBeInTheDocument()

    // Places has no key providers, so no API key row.
    expect(screen.getAllByText('API key')).toHaveLength(2)
  })

  it('never displays a full key, only the hint', async () => {
    const fullKey = 'abcd-1234-full-secret-3f9a'
    fakeBackend(() => ({ status: 200, body: [news] }))
    renderPage()

    expect(await screen.findByText('••••3f9a')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(fullKey)
    expect(document.body.textContent).not.toContain('full-secret')
  })

  it('shows a calm message when the user is not the integration lead (403)', async () => {
    fakeBackend(() => ({ status: 403, body: { detail: 'Only the integration lead can change data sources.' } }))
    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'Only the integration lead can change data sources' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument()
  })

  it('shows an error with a retry button when the backend is down', async () => {
    fakeBackend(() => new TypeError('Failed to fetch'))
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not reach the server/)
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument()
  })

  it('switching the provider sends a PATCH and shows the saved value', async () => {
    const calls = fakeBackend((call) => {
      if (call.method === 'PATCH') {
        return { status: 200, body: { ...weather, provider: 'open-meteo', value_source: 'settings' } }
      }
      return { status: 200, body: [weather] }
    })
    renderPage()

    await userEvent.click(await screen.findByRole('radio', { name: 'Open-Meteo' }))

    expect(calls).toContainEqual({ method: 'PATCH', path: '/api/datasources/weather', body: { provider: 'open-meteo' } })
    expect(await screen.findByText('Saved here')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Open-Meteo' })).toHaveAttribute('aria-checked', 'true')
  })

  it('test button shows success, then failure', async () => {
    let testCount = 0
    const calls = fakeBackend((call) => {
      if (call.path.endsWith('/test')) {
        testCount += 1
        return testCount === 1
          ? {
              status: 200,
              body: {
                service: 'weather',
                provider: 'open-meteo',
                ok: true,
                message: 'Open-Meteo answered in 245 ms.',
                latency_ms: 245,
                tested_at: '2026-10-29T09:00:00Z',
                sample_summary: 'Tomorrow in George Town: Partly cloudy, 25–32 °C, 1.2 mm rain',
              },
            }
          : {
              status: 200,
              body: {
                service: 'weather',
                provider: 'open-meteo',
                ok: false,
                message: 'Open-Meteo could not be reached (network error); tried 2 times.',
                latency_ms: 20012,
                tested_at: '2026-10-29T09:01:00Z',
                sample_summary: null,
              },
            }
      }
      return { status: 200, body: [weather] }
    })
    renderPage()

    expect(await screen.findByText('Not tested yet')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Test connection' })

    await userEvent.click(button)
    expect(calls).toContainEqual({ method: 'POST', path: '/api/datasources/weather/test', body: undefined })
    expect(await screen.findByText('Open-Meteo answered in 245 ms.')).toBeInTheDocument()
    expect(screen.getByText(/Tomorrow in George Town/)).toBeInTheDocument()

    await userEvent.click(button)
    expect(
      await screen.findByText('Open-Meteo could not be reached (network error); tried 2 times.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Open-Meteo answered in 245 ms.')).not.toBeInTheDocument()
  })
})
