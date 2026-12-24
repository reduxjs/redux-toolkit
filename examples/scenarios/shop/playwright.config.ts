import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4340',
    // TanStack Start waits for the whole render when the client looks like a bot, and Playwright's
    // own "HeadlessChrome" does. Without a normal browser name no test would see streaming.
    userAgent: devices['Desktop Chrome'].userAgent,
  },
  webServer: [
    {
      command: 'node api/server.ts',
      url: 'http://localhost:4341/__test/health',
    },
    {
      command: 'node .output/server/index.mjs',
      url: 'http://localhost:4340/',
      env: { PORT: '4340' },
    },
    {
      command: 'node .output-docs/server/index.mjs',
      url: 'http://localhost:4342/',
      env: { PORT: '4342' },
    },
  ],
})
