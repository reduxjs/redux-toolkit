import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test'

export { expect }

export type Rule = {
  path: string
  delay?: number
  fail?: 'always' | 'server' | number
}
type LogEntry = {
  method: string
  path: string
  source: string
  agent: string
  at: number
  status: number
}

const API = 'http://localhost:4330'

export const reset = (rules: Rule[] = []) =>
  fetch(`${API}/__reset`, { method: 'POST', body: JSON.stringify(rules) })
export const clearLog = () => fetch(`${API}/__clear-log`, { method: 'POST' })
export const getLog = async () =>
  (await (await fetch(`${API}/__log`)).json()) as LogEntry[]

/** `{ 'browser GET /inbox': 1 }`, after waiting long enough for stray requests to show up. */
export async function countRequests(source?: string, wait = 700) {
  await new Promise((resolve) => setTimeout(resolve, wait))
  const counts: Record<string, number> = {}
  for (const entry of await getLog()) {
    if (source && entry.source !== source) continue
    const key = `${entry.source} ${entry.method} ${entry.path}`
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

export const signInAs = (context: BrowserContext, agent: string) =>
  context.addCookies([
    { name: 'agent', value: agent, domain: 'localhost', path: '/' },
  ])

/** Every console error or warning, and every uncaught error. */
export function watchProblems(page: Page) {
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning')
      problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  return problems
}

/** Records every distinct text that `selector` has while the test runs, from before React starts. */
export async function recordText(page: Page, selector: string) {
  await page.addInitScript((sel) => {
    const seen: string[] = []
    Object.assign(window, { __seen: seen })
    const check = () => {
      const text = document.querySelector(sel)?.textContent
      if (text != null && seen.at(-1) !== text) seen.push(text)
    }
    new MutationObserver(check).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    })
  }, selector)
  return {
    read: () =>
      page.evaluate(
        () => (window as Window & { __seen?: string[] }).__seen ?? [],
      ),
    clear: () =>
      page.evaluate(() => {
        const seen = (window as Window & { __seen?: string[] }).__seen
        if (seen) seen.length = 0
      }),
  }
}

/** Holds the page's scripts back, so streamed data arrives before React hydrates. */
export async function holdScripts(page: Page) {
  let release = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await released
    await route.continue()
  })
  return release
}

/** Reads a response chunk by chunk, with the time each chunk arrived. */
export async function readStream(url: string, agent: string) {
  const start = Date.now()
  const response = await fetch(url, {
    headers: {
      cookie: `agent=${agent}`,
      'accept-encoding': 'identity',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36',
    },
  })
  const chunks: { at: number; text: string }[] = []
  const decoder = new TextDecoder()
  if (!response.body) throw new Error('No response body')
  for await (const chunk of response.body) {
    chunks.push({
      at: Date.now() - start,
      text: decoder.decode(chunk, { stream: true }),
    })
  }
  return { chunks, html: chunks.map((chunk) => chunk.text).join('') }
}

export const test = base.extend<{ problems: string[] }>({
  problems: async ({ page }, use) => {
    await use(watchProblems(page))
  },
})
