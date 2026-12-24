import { test as base, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { MockConfig, RequestLogEntry } from '../mock/server.ts'

interface Frame {
  time: number
  /** Test IDs of every visible element. */
  visible: string[]
}

declare global {
  interface Window {
    frames_: Frame[]
  }
}

function recordFrames() {
  window.frames_ = []
  const capture = () => {
    const visible = [...document.querySelectorAll('[data-testid]')]
      .filter((element) => element.checkVisibility())
      .map((element) => element.getAttribute('data-testid') ?? '')
    if (visible.join() !== window.frames_.at(-1)?.visible.join()) {
      window.frames_.push({ time: Date.now(), visible })
    }
  }
  new MutationObserver(capture).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  })
}

export class FlagApp {
  page: Page
  consoleErrors: string[] = []

  constructor(page: Page) {
    this.page = page
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        this.consoleErrors.push(message.text())
      }
    })
    page.on('pageerror', (error) => this.consoleErrors.push(String(error)))
  }

  private post(path: string, data: object = {}) {
    return this.page.request.post(`/__mock/${path}`, { data })
  }
  reset = () => this.post('reset')
  configure = (config: MockConfig) => this.post('config', config)
  addAudit = (env: string, message: string) =>
    this.post('audit', { env, message })

  async open(hash = '#/flags') {
    await this.page.goto(`/${hash}`)
  }

  async requests(match = ''): Promise<RequestLogEntry[]> {
    const response = await this.page.request.get('/__mock/log')
    const log = (await response.json()) as RequestLogEntry[]
    return log.filter((r) => new RegExp(match).test(`${r.method} ${r.url}`))
  }

  async requestLines(match = '') {
    return (await this.requests(match)).map(
      (r) => `${r.method} ${r.url.replace('/api/environments/', '')}`,
    )
  }

  /** Forgets earlier requests and screen states. */
  async mark() {
    await this.post('clear-log')
    await this.page.evaluate(() => {
      window.frames_ = window.frames_.slice(-1)
    })
  }

  async everVisible(testId: string) {
    const frames = await this.page.evaluate(() => window.frames_)
    return frames.some((frame) => frame.visible.includes(testId))
  }

  /** Waits until the server has been idle long enough to catch extra requests. */
  async settle(ms = 700) {
    await this.page.waitForTimeout(ms)
  }

  chooseEnvironment = (env: string) =>
    this.page.getByLabel('Environment').selectOption(env)
  table = () => this.page.getByTestId('flag-table')
  toggle = (name: string) =>
    this.page.getByRole('switch', { name: `Enable ${name}` })
  retry = () => this.page.getByRole('button', { name: 'Retry' })
}

export const test = base.extend<{ app: FlagApp }>({
  app: async ({ page }, use) => {
    const app = new FlagApp(page)
    await app.reset()
    await page.addInitScript(recordFrames)
    await use(app)
  },
})

export { expect }
