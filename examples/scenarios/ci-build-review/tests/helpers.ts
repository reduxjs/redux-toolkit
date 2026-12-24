import { test as base, expect, type Page } from '@playwright/test'

export interface LoggedRequest {
  method: string
  url: string
  start: number
  end: number | null
  status: number | null
}

export interface Rule {
  match: string
  delay?: number
  status?: number
  times?: number
}

interface Sighting {
  id: string
  at: number
}

declare global {
  interface Window {
    sightings: Sighting[]
  }
}

const SERVER = 'http://localhost:4310'

export class Harness {
  readonly consoleErrors: string[] = []
  readonly page: Page

  constructor(page: Page) {
    this.page = page
    page.on('pageerror', (error) => this.consoleErrors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error') this.consoleErrors.push(message.text())
    })
  }

  async control(body: { reset?: boolean; rules?: Rule[] }) {
    await fetch(`${SERVER}/__control`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
  }

  async log(): Promise<LoggedRequest[]> {
    const response = await fetch(`${SERVER}/__log`)
    return response.json()
  }

  /** Runs the action, waits for the network to settle, and returns the new requests. */
  async requestsDuring(action: () => Promise<void>, settle = 400) {
    const before = (await this.log()).length
    await action()
    await this.page.waitForTimeout(settle)
    return (await this.log()).slice(before)
  }

  /** Forgets every skeleton seen so far. */
  async clearSightings() {
    await this.page.evaluate(() => {
      window.sightings = []
    })
  }

  async sighted(id: string) {
    const all = await this.page.evaluate(() => window.sightings)
    return all.filter((sighting) => sighting.id === id).length
  }
}

export const urls = (requests: LoggedRequest[]) =>
  requests.map((request) => `${request.method} ${request.url}`).sort()

/** True when every request was sent before any of them got a response. */
export const allParallel = (requests: LoggedRequest[]) =>
  Math.max(...requests.map((request) => request.start)) <
  Math.min(...requests.map((request) => request.end ?? Infinity))

export const test = base.extend<{ app: Harness }>({
  app: async ({ page }, use) => {
    const app = new Harness(page)
    await app.control({ reset: true })
    await page.addInitScript(() => {
      window.sightings = []
      const record = (node: Node) => {
        if (!(node instanceof Element)) return
        const found = [node, ...node.querySelectorAll('[data-testid]')]
        for (const element of found) {
          const id = element.getAttribute('data-testid')
          if (id) window.sightings.push({ id, at: performance.now() })
        }
      }
      new MutationObserver((mutations) => {
        for (const mutation of mutations) mutation.addedNodes.forEach(record)
      }).observe(document, { childList: true, subtree: true })
    })
    await use(app)
    await app.control({ reset: true })
  },
})

/** Console errors that are not the browser's own report of a failed request. */
export const unexpectedErrors = (app: Harness) =>
  app.consoleErrors.filter(
    (text) => !text.startsWith('Failed to load resource'),
  )

export { expect }
