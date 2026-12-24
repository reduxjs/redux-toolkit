import { defineConfig, devices } from '@playwright/test'

const preview = (mode: string, port: number) => ({
  command: `pnpm exec vite preview --mode ${mode} --outDir dist/${mode} --port ${port}`,
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
})
const dev = (mode: string, port: number) => ({
  command: `pnpm exec vite --mode ${mode} --port ${port}`,
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
})
const project = (name: string, port: number, testMatch: string) => ({
  name,
  testMatch,
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${port}` },
})

export default defineConfig({
  testDir: './tests',
  // Each server holds one set of mock data, so tests can't overlap.
  workers: 1,
  timeout: 45_000,
  reporter: 'list',
  projects: [
    project('query', 4320, 'flows.spec.ts'),
    project('suspense', 4321, 'flows.spec.ts'),
    project('mixed', 4322, 'flows.spec.ts'),
    project('repro', 4325, 'repro.spec.ts'),
    project('dev-query', 4323, 'strict-mode.spec.ts'),
    project('dev-suspense', 4324, 'strict-mode.spec.ts'),
  ],
  webServer: [
    preview('query', 4320),
    preview('suspense', 4321),
    preview('mixed', 4322),
    { ...preview('repro', 4325), url: 'http://localhost:4325/repro.html' },
    dev('query', 4323),
    dev('suspense', 4324),
  ],
})
