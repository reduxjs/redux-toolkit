import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 20_000,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], viewport: { width: 1200, height: 700 } },
  projects: [
    { name: 'production', use: { baseURL: 'http://localhost:4310' } },
    {
      name: 'development',
      use: { baseURL: 'http://localhost:4311' },
      grep: /@dev/,
    },
  ],
  webServer: [
    { command: 'node server/index.ts', url: 'http://localhost:4310/__log' },
    {
      command: 'node node_modules/vite/bin/vite.js --port 4311 --strictPort',
      url: 'http://localhost:4311',
    },
  ],
})
