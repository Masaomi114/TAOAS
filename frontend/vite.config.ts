/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
