import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test'

const API = 'http://localhost:4350'

export type LogEntry = {
  side: 'server' | 'browser'
  method: string
  path: string
  user: string | null
  status: number
  at: number
}
type Rule = { delay?: number; status?: number; times?: number }

const post = async (path: string, body?: unknown) => {
  await fetch(API + path, { method: 'POST', body: JSON.stringify(body ?? {}) })
}

export const api = {
  reset: () => post('/__reset'),
  clearLog: () => post('/__clear-log'),
  rules: (rules: Record<string, Rule>) => post('/__rules', rules),
  notice: (id: string, notice: string) => post('/__notice', { id, notice }),
  log: async () => (await (await fetch(`${API}/__log`)).json()) as LogEntry[],
  /** Requests from one side, as sorted "METHOD /path" strings. */
  requests: async (side: LogEntry['side']) =>
    (await api.log())
      .filter((entry) => entry.side === side)
      .map((entry) => `${entry.method} ${entry.path}`)
      .sort(),
}

export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      await api.reset()
      const problems: string[] = []
      page.on('pageerror', (error) => problems.push(`uncaught: ${error}`))
      page.on('console', (message) => {
        if (message.type() !== 'error' && message.type() !== 'warning') return
        // Chrome's own message for a 4xx or 5xx response
        if (message.text().startsWith('Failed to load resource')) return
        problems.push(`${message.type()}: ${message.text()}`)
      })
      await use(problems)
      expect(problems, 'console and page errors').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

export const signInAs = (context: BrowserContext, user: string) =>
  context.addCookies([
    { name: 'session', value: `session-${user}`, url: 'http://localhost' },
  ])

/** Moves the browser's clock, so that server data looks older or newer. It keeps ticking. */
export const shiftBrowserClock = (page: Page, ms: number) =>
  page.clock.install({ time: Date.now() + ms })

/** Records the page text after every DOM change, to catch states that last one frame. */
export const recordText = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    new MutationObserver(() => {
      const text = document.body?.innerText
      if (text && text !== seen.at(-1)) seen.push(text)
    }).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    })
  })

export const seenText = (page: Page) =>
  page.evaluate(() => (window as unknown as { seen: string[] }).seen)

export const forgetText = (page: Page) =>
  page.evaluate(() => {
    ;(window as unknown as { seen: string[] }).seen.length = 0
  })

/** Text of the HTML, without the JSON that Next puts beside it. */
export const visibleHtml = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replaceAll('<!-- -->', '')

export const HOURS = 60 * 60 * 1000
/** Long enough for an unwanted request to show up in the log. */
export const settle = (page: Page) => page.waitForTimeout(600)
