import { test as base, expect, type Page } from '@playwright/test'

export const API = 'http://localhost:4341'
export const DOCS_SETUP = 'http://localhost:4342'

type LogEntry = { from: 'server' | 'browser'; method: string; url: string }
type Rule = {
  method?: string
  path: string
  delay?: number
  status?: number
  times?: number
}

const post = (path: string, body: unknown) =>
  fetch(API + path, { method: 'POST', body: JSON.stringify(body) })

export class Visitor {
  constructor(readonly name: string) {}

  setRules = (...rules: Rule[]) =>
    post(`/__test/rules?visitor=${this.name}`, rules)

  /** `GET /cart` style labels of every request the API received. */
  async requests(from: 'server' | 'browser') {
    const res = await fetch(`${API}/__test/log?visitor=${this.name}`)
    const log = (await res.json()) as LogEntry[]
    return log
      .filter((entry) => entry.from === from)
      .map((entry) => `${entry.method} ${entry.url}`)
      .sort()
  }

  async openStreams() {
    const res = await fetch(`${API}/__test/streams?visitor=${this.name}`)
    return (await res.json()) as number
  }

  /** Reads a page the way a browser would, keeping the time of each chunk. */
  async readHtml(url: string) {
    const start = performance.now()
    const res = await fetch(url, {
      headers: {
        cookie: `visitor=${this.name}`,
        accept: 'text/html',
        'user-agent': 'Mozilla/5.0 Chrome/140.0.0.0',
      },
    })
    const chunks: { at: number; text: string }[] = []
    const decoder = new TextDecoder()
    for await (const chunk of res.body!) {
      chunks.push({
        at: Math.round(performance.now() - start),
        text: decoder.decode(chunk, { stream: true }),
      })
    }
    return {
      status: res.status,
      chunks,
      html: chunks.map((chunk) => chunk.text).join(''),
    }
  }
}

export const setStock = (id: string, stock: number) =>
  post('/__test/stock', { id, stock })

let nextVisitor = 1

export const test = base.extend<{ visitor: Visitor; problems: string[] }>({
  visitor: async ({ context }, use) => {
    const visitor = new Visitor(`v${process.pid}-${nextVisitor++}`)
    await context.addCookies([
      { name: 'visitor', value: visitor.name, domain: 'localhost', path: '/' },
    ])
    await use(visitor)
  },
  /** Every console error, warning and uncaught error on the page. */
  problems: [
    async ({ page }, use) => {
      const problems: string[] = []
      page.on('pageerror', (error) => problems.push(`uncaught: ${error}`))
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') {
          problems.push(`${message.type()}: ${message.text()}`)
        }
      })
      await use(problems)
    },
    { auto: true },
  ],
})

/** Resolves once React has attached to the page, so clicks are handled. */
export const waitForHydration = (page: Page) =>
  page.waitForFunction(() =>
    Object.keys(document.querySelector('header') ?? {}).some((key) =>
      key.startsWith('__reactFiber'),
    ),
  )

export { expect }
