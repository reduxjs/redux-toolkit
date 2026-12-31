import {
  clearLog,
  countRequests,
  expect,
  getLog,
  holdScripts,
  readStream,
  recordText,
  reset,
  signInAs,
  test,
} from './helpers'

const HISTORY = '/customers/c1/history'
const SCORE = '/customers/c1/satisfaction'

const ticketRequests = (id: number) => ({
  [`rsc GET /tickets/${id}`]: 1,
  [`rsc GET /customers/c${id}/history`]: 1,
  [`rsc GET /customers/c${id}/satisfaction`]: 1,
})

test.beforeEach(async ({ context }) => {
  await reset()
  await signInAs(context, 'alice')
})

test('first load: everything comes from the server, once @dev', async ({
  page,
  problems,
}) => {
  await reset([
    { path: HISTORY, delay: 800 },
    { path: SCORE, delay: 400 },
  ])
  await page.goto('/tickets/1')
  await expect(page.getByTestId('history')).toContainText(
    'alice order A for c1',
  )
  await expect(page.getByTestId('score')).toHaveText('87% satisfied')
  await expect(page.getByTestId('unread')).toHaveText('3 unread')
  expect(await countRequests()).toEqual({
    'rsc GET /me': 1,
    'rsc GET /inbox': 1,
    ...ticketRequests(1),
  })
  expect(problems).toEqual([])
})

test('first load: data that arrives before React hydrates causes no mismatch @dev', async ({
  page,
  problems,
}) => {
  await reset([
    { path: HISTORY, delay: 100 },
    { path: SCORE, delay: 100 },
  ])
  const release = await holdScripts(page)
  await page.goto('/tickets/1', { waitUntil: 'commit' })
  await page.waitForTimeout(1500)
  release()
  await expect(page.getByTestId('history')).toContainText(
    'alice order A for c1',
  )
  await expect(page.getByTestId('score')).toHaveText('87% satisfied')
  expect(await countRequests('browser')).toEqual({})
  expect(await countRequests('ssr', 0)).toEqual({})
  expect(problems).toEqual([])
})

test('first HTML has the ticket and fallbacks, and the panels stream in order', async ({
  baseURL,
}) => {
  await reset([
    { path: HISTORY, delay: 1200 },
    { path: SCORE, delay: 600 },
  ])
  const { chunks, html } = await readStream(`${baseURL}/tickets/1`, 'alice')
  const early = chunks
    .filter((chunk) => chunk.at < 500)
    .map((chunk) => chunk.text)
    .join('')
  for (const text of [
    'Alice Anders',
    'alice ticket 3',
    'alice question 1',
    'alice note 1',
    'Loading history',
    'Loading satisfaction',
  ]) {
    expect(early).toContain(text)
  }
  expect(early).toMatch(/data-testid="unread">3/)
  expect(early).not.toContain('order A for c1')
  expect(early).not.toContain('satisfied')
  const arrival = (text: string) =>
    chunks.find((chunk) => chunk.text.includes(text))?.at ?? 0
  expect(arrival('data-testid="score"')).toBeGreaterThan(550)
  expect(arrival('data-testid="history"')).toBeGreaterThan(1150)
  expect(html).toContain('alice order A for c1')
})

test('server failure: only that panel fails, and one click retries it @dev', async ({
  page,
}) => {
  await reset([{ path: SCORE, delay: 300, fail: 'server' }])
  await page.goto('/tickets/1')
  await expect(page.getByText('Could not load satisfaction')).toBeVisible()
  await expect(page.getByTestId('history')).toContainText(
    'alice order A for c1',
  )
  await expect(page.getByTestId('messages')).toContainText('alice question 1')
  expect(await countRequests('browser')).toEqual({})
  expect(await countRequests('ssr', 0)).toEqual({})

  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(
    page.getByText('Loading satisfaction', { exact: true }),
  ).toBeVisible()
  await expect(page.getByTestId('score')).toHaveText('87% satisfied')
  expect(await countRequests('browser')).toEqual({
    [`browser GET ${SCORE}`]: 1,
  })
})

test('server failure: the upstream error text is not sent', async ({
  baseURL,
}) => {
  await reset([{ path: SCORE, fail: 'always' }])
  const { html } = await readStream(`${baseURL}/tickets/1`, 'alice')
  expect(html).not.toContain('secret-upstream-detail')
  expect(await countRequests('ssr')).toEqual({})
})

for (const timing of ['after', 'before'] as const) {
  test(`server failure ${timing} hydration: no request until the click, and a failed retry stops`, async ({
    page,
  }) => {
    await reset([
      { path: SCORE, delay: timing === 'after' ? 1500 : 100, fail: 'always' },
    ])
    const release = timing === 'before' ? await holdScripts(page) : undefined
    await page.goto('/tickets/1', { waitUntil: 'commit' })
    if (release) {
      await page.waitForTimeout(1000)
      release()
    }
    await expect(page.getByText('Could not load satisfaction')).toBeVisible()
    expect.soft(await countRequests('browser')).toEqual({})
    await clearLog()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByText('Loading satisfaction')).toBeVisible()
    await expect(page.getByText('Could not load satisfaction')).toBeVisible()
    expect(await countRequests('browser', 2000)).toEqual({
      [`browser GET ${SCORE}`]: 1,
    })
  })
}

test('server failure, retry, another ticket, Back: the retried score stays @dev', async ({
  page,
}) => {
  await reset([{ path: SCORE, delay: 1500, fail: 'server' }])
  await page.goto('/tickets/1')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByTestId('score')).toHaveText('87% satisfied')
  await page.getByRole('link', { name: 'alice ticket 2' }).click()
  await expect(page.getByTestId('history')).toContainText('for c2')
  await clearLog()
  await page.goBack()
  await expect(page.getByTestId('messages')).toContainText('alice question 1')
  await expect(page.getByTestId('score')).toHaveText('87% satisfied')
  expect(await countRequests()).toEqual({})
})

test('router.refresh() brings newer server data into mounted components @dev', async ({
  page,
  problems,
}) => {
  await page.goto('/tickets/1')
  await expect(page.getByTestId('score')).toBeVisible()
  await expect(page.getByTestId('history')).toBeVisible()
  // Another tab replies
  await fetch('http://localhost:4330/tickets/1/replies', {
    method: 'POST',
    headers: { 'x-agent': 'alice' },
    body: JSON.stringify({ text: 'from another tab' }),
  })
  await clearLog()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByTestId('messages')).toContainText('from another tab')
  await expect(page.getByTestId('inbox')).toContainText('from another tab')
  await expect(page.getByTestId('unread')).toHaveText('2 unread')
  await expect(page.getByTestId('score')).toBeVisible()
  expect(await countRequests()).toEqual({
    'rsc GET /me': 1,
    'rsc GET /inbox': 1,
    ...ticketRequests(1),
  })
  expect(problems).toEqual([])
})

async function reply(page: import('@playwright/test').Page, text: string) {
  await page.getByLabel('Reply').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByTestId('messages')).toContainText(text)
  await expect(page.getByTestId('inbox')).toContainText(text)
}

test('reply updates the open ticket, the inbox row and the unread count @dev', async ({
  page,
  problems,
}) => {
  await page.goto('/tickets/1')
  await expect(page.getByTestId('score')).toBeVisible()
  await clearLog()
  await reply(page, 'my reply')
  await expect(page.getByTestId('unread')).toHaveText('2 unread')
  expect(await countRequests()).toEqual({
    'browser POST /tickets/1/replies': 1,
    'browser GET /tickets/1': 1,
    'browser GET /inbox': 1,
  })
  expect(problems).toEqual([])
})

test('reply, open another ticket, Back: the reply never disappears @dev', async ({
  page,
  problems,
}) => {
  const messages = await recordText(page, '[data-testid=messages]')
  await page.goto('/tickets/1')
  await expect(page.getByTestId('score')).toBeVisible()
  await reply(page, 'my reply')

  await clearLog()
  await page.getByRole('link', { name: 'alice ticket 2' }).click()
  await expect(page.getByTestId('messages')).toContainText('alice question 2')
  await expect(page.getByTestId('history')).toContainText('for c2')
  await expect(page.getByTestId('score')).toBeVisible()
  expect(await countRequests()).toEqual(ticketRequests(2))

  await messages.clear()
  await clearLog()
  await page.goBack()
  await expect(page.getByTestId('messages')).toContainText('alice question 1')
  await page.waitForTimeout(500)
  for (const text of await messages.read()) {
    if (text.includes('alice question 1')) expect(text).toContain('my reply')
  }
  await expect(page.getByTestId('inbox')).toContainText('my reply')
  await expect(page.getByTestId('unread')).toHaveText('2 unread')
  expect(await countRequests('browser')).toEqual({})
  expect(problems).toEqual([])
})

for (const query of ['', '?maxAge=30'])
  test(`Back after ticket 1${query} left the client cache still shows the reply`, async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const messages = await recordText(page, '[data-testid=messages]')
    await page.goto(`/tickets/1${query}`)
    await expect(page.getByTestId('score')).toBeVisible()
    await reply(page, 'my reply')
    await page.getByRole('link', { name: 'alice ticket 2' }).click()
    await expect(page.getByTestId('messages')).toContainText('alice question 2')
    // keepUnusedDataFor is 60 seconds
    await page.waitForTimeout(65_000)
    await clearLog()
    await messages.clear()
    await page.goBack()
    await expect(page.getByTestId('messages')).toContainText('alice question 1')
    console.log(
      'requests after Back:',
      await countRequests(),
      await messages.read(),
    )
    await expect(page.getByTestId('messages')).toContainText('my reply')
  })

test('Back with the browser clock two minutes behind the server still shows the reply', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const realNow = Date.now.bind(Date)
    Date.now = () => realNow() - 120_000
  })
  await page.goto('/tickets/1')
  await expect(page.getByTestId('score')).toBeVisible()
  await reply(page, 'my reply')
  await page.getByRole('link', { name: 'alice ticket 2' }).click()
  await expect(page.getByTestId('messages')).toContainText('alice question 2')
  await page.goBack()
  await expect(page.getByTestId('messages')).toContainText('alice question 1')
  await page.waitForTimeout(500)
  await expect(page.getByTestId('messages')).toContainText('my reply')
})

test('home to ticket: the ticket loads on the server only @dev', async ({
  page,
  problems,
}) => {
  await reset([{ path: HISTORY, delay: 600 }])
  await page.goto('/')
  await expect(page.getByText('Choose a ticket')).toBeVisible()
  await page.waitForTimeout(300)
  await clearLog()
  await page.getByRole('link', { name: 'alice ticket 1' }).click()
  await expect(page.getByText('Loading history')).toBeVisible()
  await expect(page.getByTestId('history')).toBeVisible()
  expect(await countRequests()).toEqual(ticketRequests(1))
  expect(problems).toEqual([])
})

test('two agents at once: no response mixes their data', async ({
  baseURL,
}) => {
  await reset([{ path: HISTORY, delay: 50 }])
  const pages = await Promise.all(
    Array.from({ length: 40 }, async (_, i) => {
      const agent = i % 2 ? 'bob' : 'alice'
      return {
        agent,
        html: (await readStream(`${baseURL}/tickets/1`, agent)).html,
      }
    }),
  )
  for (const { agent, html } of pages) {
    const [own, other] = agent === 'bob' ? ['bob', /alice/i] : ['alice', /bob/i]
    expect(html).toContain(`${own} order A`)
    expect(html).not.toMatch(other)
  }
  expect((await getLog()).filter((entry) => entry.source !== 'rsc')).toEqual([])
})

test("switching agents without a reload shows none of the first agent's data @dev", async ({
  page,
  problems,
}) => {
  const body = await recordText(page, 'body')
  await page.goto('/tickets/1')
  await expect(page.getByTestId('agent')).toHaveText('Alice Anders')
  await page.evaluate(() => Object.assign(window, { __sameDocument: true }))
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await body.clear()
  await page.getByRole('button', { name: 'Bob' }).click()
  await expect(page.getByTestId('agent')).toHaveText('Bob Brandt')
  await page.getByRole('link', { name: 'bob ticket 1' }).click()
  await expect(page.getByTestId('history')).toContainText('bob order A')
  for (const text of await body.read()) {
    // The document's inline scripts still hold Alice's first payload
    expect(text.replace(/self\.__next_f\.push[\s\S]*?\]\)/g, '')).not.toContain(
      'Alice Anders',
    )
  }
  expect(await page.evaluate(() => '__sameDocument' in window)).toBe(true)
  expect(await countRequests('browser')).toEqual({})
  expect(problems).toEqual([])
})
