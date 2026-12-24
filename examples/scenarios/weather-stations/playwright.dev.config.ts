import { defineConfig } from '@playwright/test'

/** Runs against `next dev`, which has checks and warnings that production leaves out. */
export default defineConfig({
  testDir: './tests/dev',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4352' },
  webServer: [
    {
      command: 'node mock-api/server.ts',
      url: 'http://localhost:4350/__health',
    },
    {
      command: 'next dev --port 4352',
      url: 'http://localhost:4352/sign-in',
      timeout: 120_000,
      stdout: 'pipe',
    },
  ],
})
