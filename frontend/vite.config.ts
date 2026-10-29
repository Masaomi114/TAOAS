/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The release version, e.g. "0.1.0-ea", read from package.json at build time.
// It must match __version__ in backend/app/__init__.py (a backend test checks this).
const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Replaces __APP_VERSION__ in the code with the version text (see src/lib/version.ts).
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  server: {
    // The app calls relative URLs like /api/trips; Vite forwards them to the backend.
    proxy: {
      '/api': 'http://127.0.0.1:8000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Same time zone on every computer, so date tests give the same result.
    env: { TZ: 'UTC' },
    // Process CSS so the colour-scan test can read the real file contents.
    css: { include: [/.+/], modules: { classNameStrategy: 'non-scoped' } },
  },
})
