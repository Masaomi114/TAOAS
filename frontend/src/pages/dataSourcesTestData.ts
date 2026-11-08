/**
 * Example API data for the Data Sources tests (DataSourcesPage.test.tsx and
 * DataSourceSection.test.tsx). Not used by the app itself.
 */
import { vi } from 'vitest'
import type { DataSourceRead } from '../api/client'

export const weather: DataSourceRead = {
  service: 'weather',
  display_name: 'Weather',
  description: 'Daily forecasts for destination scoring and the itinerary.',
  providers: [
    { id: 'mock', display_name: 'Mock data', requires_api_key: false, implemented: true },
    { id: 'open-meteo', display_name: 'Open-Meteo', requires_api_key: false, implemented: true },
    { id: 'openweather', display_name: 'OpenWeather', requires_api_key: true, implemented: false },
  ],
  provider: 'mock',
  value_source: 'default',
  uses_api_key: true,
  api_key_set: false,
  api_key_hint: null,
  api_key_source: null,
  can_save_api_key: true,
  last_test: null,
  warning: null,
  updated_at: null,
}

export const news: DataSourceRead = {
  service: 'news',
  display_name: 'News',
  description: 'Recent news about a destination, used for safety checks.',
  providers: [
    { id: 'mock', display_name: 'Mock data', requires_api_key: false, implemented: true },
    { id: 'newsapi', display_name: 'NewsAPI', requires_api_key: true, implemented: false },
  ],
  provider: 'mock',
  value_source: 'environment',
  uses_api_key: true,
  api_key_set: true,
  api_key_hint: '••••3f9a',
  api_key_source: 'settings',
  can_save_api_key: true,
  last_test: { ok: true, message: 'Mock data works. No outside service is called.', tested_at: '2026-10-29T08:00:00Z' },
  warning: null,
  updated_at: '2026-10-29T07:00:00Z',
}

export const geocoding: DataSourceRead = {
  ...weather,
  service: 'geocoding',
  display_name: 'Places',
  description: 'Turns destination names into map coordinates.',
  providers: weather.providers.slice(0, 2),
  uses_api_key: false,
}

/** A recorded fetch call: method, path and the JSON body (if any). */
export interface FetchCall {
  method: string
  path: string
  body: unknown
}

type Answer = { status: number; body?: unknown } | Error

/**
 * Replace fetch with a fake backend. `answer` gets each call and returns the
 * response (or an Error to simulate a network failure). Returns the call list.
 */
export function fakeBackend(answer: (call: FetchCall) => Answer): FetchCall[] {
  const calls: FetchCall[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const call: FetchCall = {
        method: init?.method ?? 'GET',
        path,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      }
      calls.push(call)
      const result = answer(call)
      if (result instanceof Error) {
        throw result
      }
      return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json' },
      })
    }),
  )
  return calls
}
