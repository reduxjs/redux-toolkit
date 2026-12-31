import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 6_000 },
  reporter: 'list',
  use: { ...devices['Desktop Chrome'] },
  projects: [
    { name: 'production', use: { baseURL: 'http://localhost:4331' } },
    {
      name: 'development',
      use: { baseURL: 'http://localhost:4332' },
      grep: /@dev/,
    },
  ],
  webServer: [
    { command: 'node server/api.ts', url: 'http://localhost:4330/__log' },
    {
      command: 'node node_modules/next/dist/bin/next start --port 4331',
      url: 'http://localhost:4331',
    },
    {
      command: 'node node_modules/next/dist/bin/next dev --port 4332',
      url: 'http://localhost:4332',
    },
  ],
})
