import { defineConfig } from '@playwright/test'

/** Runs against the production build. */
export default defineConfig({
  testDir: './tests',
  testIgnore: '**/dev/**',
  // One mock API holds the state for every test
  workers: 1,
  timeout: 30_000,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4351' },
  webServer: [
    {
      command: 'node mock-api/server.ts',
      url: 'http://localhost:4350/__health',
    },
    {
      command: 'next build && next start --port 4351',
      url: 'http://localhost:4351/sign-in',
      timeout: 240_000,
      stdout: 'pipe',
    },
  ],
})
