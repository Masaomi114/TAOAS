import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSourceRead } from '../api/client'
import { DataSourceSection } from './DataSourceSection'
import { fakeBackend, news, weather } from './dataSourcesTestData'

const NEW_KEY = 'brand-new-secret-key-9z8y'

afterEach(() => vi.unstubAllGlobals())

describe('DataSourceSection', () => {
  it('adds a key with a secure field and clears it right after saving', async () => {
    const calls = fakeBackend(() => ({
      status: 200,
      body: { ...weather, api_key_set: true, api_key_hint: '••••9z8y', api_key_source: 'settings' },
    }))
    render(<DataSourceSection initialService={weather} />)

    expect(screen.getByText('Not set')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Add key' }))

    const field = screen.getByLabelText('New Weather API key')
    expect(field).toHaveAttribute('type', 'password')
    expect(field).toHaveAttribute('autocomplete', 'off')
    expect(field).toHaveValue('')

    await userEvent.type(field, NEW_KEY)
    await userEvent.click(screen.getByRole('button', { name: 'Save key' }))

    expect(calls).toEqual([{ method: 'PATCH', path: '/api/datasources/weather', body: { api_key: NEW_KEY } }])
    expect(await screen.findByText('••••9z8y')).toBeInTheDocument()
    expect(screen.queryByLabelText('New Weather API key')).not.toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain(NEW_KEY)

    // Opening the field again never shows the old key.
    await userEvent.click(screen.getByRole('button', { name: 'Replace key' }))
    expect(screen.getByLabelText('New Weather API key')).toHaveValue('')
  })

  it('shows the backend message when the key cannot be saved and keeps no key', async () => {
    fakeBackend(() => ({
      status: 400,
      body: { detail: 'API keys cannot be saved because SETTINGS_ENCRYPTION_KEY is not set.' },
    }))
    render(<DataSourceSection initialService={weather} />)

    await userEvent.click(screen.getByRole('button', { name: 'Add key' }))
    await userEvent.type(screen.getByLabelText('New Weather API key'), NEW_KEY)
    await userEvent.click(screen.getByRole('button', { name: 'Save key' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('SETTINGS_ENCRYPTION_KEY is not set')
    expect(screen.getByLabelText('New Weather API key')).toHaveValue('')
  })

  it('asks for confirmation before removing a key', async () => {
    const calls = fakeBackend(() => ({
      status: 200,
      body: { ...news, api_key_set: false, api_key_hint: null, api_key_source: null },
    }))
    render(<DataSourceSection initialService={news} />)

    await userEvent.click(screen.getByRole('button', { name: 'Remove key' }))
    expect(screen.getByText('Remove the saved News API key?')).toBeInTheDocument()
    expect(calls).toHaveLength(0)

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))

    expect(calls).toEqual([{ method: 'PATCH', path: '/api/datasources/news', body: { clear_api_key: true } }])
    expect(await screen.findByText('Not set')).toBeInTheDocument()
  })

  it('disables adding keys when the backend cannot encrypt them', () => {
    render(<DataSourceSection initialService={{ ...weather, can_save_api_key: false }} />)

    expect(screen.getByRole('button', { name: 'Add key' })).toBeDisabled()
    expect(screen.getByText(/set SETTINGS_ENCRYPTION_KEY in backend\/.env/)).toBeInTheDocument()
  })

  it('shows a 422 message when a provider is refused', async () => {
    fakeBackend(() => ({
      status: 422,
      body: { detail: [{ type: 'value_error', loc: ['body', 'provider'], msg: 'Open-Meteo is down for maintenance.' }] },
    }))
    render(<DataSourceSection initialService={weather} />)

    await userEvent.click(screen.getByRole('radio', { name: 'Open-Meteo' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Open-Meteo is down for maintenance.')
    expect(screen.getByRole('radio', { name: 'Mock data' })).toHaveAttribute('aria-checked', 'true')
  })

  it('a network failure during the test shows a message instead of crashing', async () => {
    fakeBackend(() => new TypeError('Failed to fetch'))
    render(<DataSourceSection initialService={weather} />)

    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Test connection' })).toBeEnabled()
  })

  it('uses a select with disabled "Coming soon" options for more than three providers', async () => {
    const manyProviders: DataSourceRead = {
      ...weather,
      providers: [
        ...weather.providers,
        { id: 'met-malaysia', display_name: 'MET Malaysia', requires_api_key: false, implemented: true },
      ],
    }
    const calls = fakeBackend(() => ({ status: 200, body: { ...manyProviders, provider: 'met-malaysia' } }))
    render(<DataSourceSection initialService={manyProviders} />)

    const select = screen.getByLabelText('Provider')
    expect(screen.getByRole('option', { name: 'OpenWeather (Coming soon)' })).toBeDisabled()

    await userEvent.selectOptions(select, 'met-malaysia')

    expect(calls).toEqual([{ method: 'PATCH', path: '/api/datasources/weather', body: { provider: 'met-malaysia' } }])
  })

  it('shows the backend warning and the last stored test', () => {
    render(
      <DataSourceSection
        initialService={{ ...news, warning: 'NewsAPI is not available yet (coming soon), so Mock data is used instead.' }}
      />,
    )

    expect(screen.getByText(/so Mock data is used instead/)).toBeInTheDocument()
    expect(screen.getByText('Mock data works. No outside service is called.')).toBeInTheDocument()
    expect(screen.getByText(/^Tested/)).toBeInTheDocument()
  })
})
