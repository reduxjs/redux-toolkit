import { expect, test } from './harness.ts'
import type { FlagApp } from './harness.ts'

const isExpectedFailureLog = (text: string) =>
  text.startsWith('Failed to load resource') ||
  text.includes('React will try to recreate this component tree') ||
  /^\{?status: /.test(text) ||
  text.startsWith('{status:') ||
  text.startsWith('Object')

const HEADER = 'enabled-count'

async function openList(app: FlagApp) {
  await app.open()
  await expect(app.table()).toBeVisible()
  await app.settle(200)
  await app.mark()
}

async function openFlag(app: FlagApp, key = 'checkout-v2') {
  await app.open(`#/flags/${key}`)
  await expect(app.page.getByTestId('rules')).toBeVisible()
  await expect(app.page.getByTestId('usage')).toBeVisible()
  await app.settle(200)
  await app.mark()
}

test('1. first load of the list', async ({ app }) => {
  await app.open()
  await expect(app.page.getByTestId('list-skeleton')).toBeVisible()
  await expect(app.table()).toBeVisible()
  await expect(app.page.getByTestId(HEADER)).toHaveText('3 of 5 enabled')
  await app.settle()
  expect(await app.requestLines()).toEqual(['GET production/flags'])
  expect(app.consoleErrors).toEqual([])
})

test.describe('2. environment change on the list', () => {
  test('keeps the old rows, dimmed and locked', async ({ app }) => {
    await openList(app)
    await app.configure({ delays: [{ match: 'staging', ms: 600 }] })
    await app.chooseEnvironment('staging')
    await expect(app.page.getByLabel('Environment')).toHaveValue('staging')
    await expect(app.page.getByTestId('list-stale')).toBeVisible()
    await expect(app.table()).toHaveAttribute('data-env', 'production')
    await expect(app.toggle('Dark mode')).toBeDisabled()
    await expect(app.table()).toHaveAttribute('data-env', 'staging')
    await expect(app.toggle('Dark mode')).toBeEnabled()
    await app.settle()
    expect(await app.requestLines()).toEqual(['GET staging/flags'])
    expect(await app.everVisible('list-skeleton')).toBe(false)

    await app.mark()
    await app.chooseEnvironment('production')
    await expect(app.table()).toHaveAttribute('data-env', 'production')
    await app.settle()
    expect(await app.requestLines()).toEqual([])
    expect(await app.everVisible('list-skeleton')).toBe(false)
    expect(app.consoleErrors).toEqual([])
  })

  test('two quick changes end on the last one', async ({ app }) => {
    await openList(app)
    await app.configure({
      delays: [
        { match: 'staging', ms: 800 },
        { match: 'development', ms: 200 },
      ],
    })
    await app.chooseEnvironment('staging')
    await app.chooseEnvironment('development')
    await expect(app.table()).toHaveAttribute('data-env', 'development')
    await app.settle(1000)
    await expect(app.table()).toHaveAttribute('data-env', 'development')
    await expect(app.toggle('Dark mode')).toBeEnabled()
    expect(await app.requestLines()).toEqual([
      'GET staging/flags',
      'GET development/flags',
    ])
    expect(await app.everVisible('list-skeleton')).toBe(false)
  })
})

test('3. search', async ({ app }) => {
  await openList(app)
  await app.configure({ delays: [{ match: 'search', ms: 500 }] })
  const input = app.page.getByLabel('Search flags')
  await input.pressSequentially('dark', { delay: 40 })
  await expect(app.page.getByTestId('list-stale')).toBeVisible()
  await expect(app.table().getByRole('row')).toHaveCount(5)
  await expect(app.table().getByRole('row')).toHaveCount(1)
  await expect(input).toHaveValue('dark')
  await expect(input).toBeFocused()
  expect(await app.requestLines()).toEqual(['GET production/flags?search=dark'])

  await input.fill('')
  await expect(app.table().getByRole('row')).toHaveCount(5)
  await app.settle()
  expect(await app.requests()).toHaveLength(1)
  expect(await app.everVisible('list-skeleton')).toBe(false)
  expect(app.consoleErrors).toEqual([])
})

test.describe('4. open a flag', () => {
  test('requests and round trips', async ({ app }, testInfo) => {
    await openList(app)
    await app.page.getByRole('link', { name: 'New checkout' }).click()
    await expect(app.page.getByTestId('detail-skeleton')).toBeVisible()
    await expect(app.page.getByTestId('rules')).toBeVisible()
    await expect(app.page.getByTestId('usage')).toBeVisible()
    await app.settle()
    const all = await app.requests()
    expect(all.map((r) => r.url.split('/environments/')[1]).sort()).toEqual([
      'production/flags/checkout-v2',
      'production/flags/checkout-v2/usage',
      'production/rulesets/rs-production-checkout-v2',
      'production/segments',
    ])
    const [flag] = await app.requests('flags/checkout-v2$')
    const [segments] = await app.requests('segments')
    const [usage] = await app.requests('usage')
    const [rules] = await app.requests('rulesets')
    const flagEnd = flag.end ?? 0
    expect(rules.start).toBeGreaterThanOrEqual(flagEnd)
    if (testInfo.project.name === 'query') {
      expect(segments.start).toBeGreaterThanOrEqual(flagEnd)
      expect(usage.start).toBeGreaterThanOrEqual(flagEnd)
    } else {
      expect(segments.start).toBeLessThan(flagEnd)
      expect(usage.start).toBeLessThan(flagEnd)
    }
    expect(app.consoleErrors).toEqual([])

    await app.page.getByRole('link', { name: 'Flags' }).click()
    await expect(app.table()).toBeVisible()
    await app.mark()
    await app.page.getByRole('link', { name: 'New checkout' }).click()
    await expect(app.page.getByTestId('usage')).toBeVisible()
    await app.settle()
    expect(await app.requestLines()).toEqual([])
    for (const name of ['detail', 'rules', 'usage']) {
      expect(await app.everVisible(`${name}-skeleton`)).toBe(false)
    }
  })

  test('a slow usage panel does not hold back the page', async ({ app }) => {
    await app.configure({ delays: [{ match: 'usage', ms: 2000 }] })
    await app.open('#/flags/checkout-v2')
    await expect(app.page.getByTestId('rules')).toBeVisible()
    await expect(app.page.getByTestId('flag-summary')).toBeVisible()
    await expect(app.page.getByTestId('usage-skeleton')).toBeVisible()
    await expect(app.page.getByTestId('usage')).toBeVisible()
  })
})

test.describe('5. environment change on the flag page', () => {
  test('keeps the old flag until the new one arrives', async ({ app }) => {
    await openFlag(app)
    await app.configure({ delays: [{ match: 'staging', ms: 400 }] })
    await app.chooseEnvironment('staging')
    const summary = app.page.getByTestId('flag-summary')
    await expect(app.page.getByTestId('detail-stale')).toBeVisible()
    await expect(summary).toHaveAttribute('data-env', 'production')
    await expect(app.toggle('New checkout')).toBeDisabled()
    await expect(summary).toHaveAttribute('data-env', 'staging')
    await expect(app.toggle('New checkout')).toBeEnabled()
    await app.settle(1000)
    expect((await app.requestLines()).sort()).toEqual([
      'GET staging/flags',
      'GET staging/flags/checkout-v2',
      'GET staging/flags/checkout-v2/usage',
      'GET staging/rulesets/rs-staging-checkout-v2',
      'GET staging/segments',
    ])
    expect(await app.everVisible('detail-skeleton')).toBe(false)
    expect(app.consoleErrors).toEqual([])
  })

  test('a slow usage panel does not hold back the new flag', async ({
    app,
  }) => {
    await openFlag(app)
    await app.configure({ delays: [{ match: 'staging.*usage', ms: 3000 }] })
    await app.chooseEnvironment('staging')
    await expect(app.page.getByTestId('flag-summary')).toHaveAttribute(
      'data-env',
      'staging',
      { timeout: 1500 },
    )
  })

  test('a flag missing from the new environment', async ({ app }) => {
    await app.open()
    await app.chooseEnvironment('staging')
    await app.page.getByRole('link', { name: 'Team billing' }).click()
    await expect(app.page.getByTestId('rules')).toBeVisible()
    await expect(app.page.getByTestId('usage')).toBeVisible()
    await app.mark()
    await app.chooseEnvironment('production')
    await expect(app.page.getByTestId('detail-error')).toContainText(
      'Not found',
    )
    await app.settle(1500)
    expect(await app.requests('team-billing$')).toHaveLength(1)
    expect(await app.requests('rulesets')).toHaveLength(0)
    await expect(app.page.getByTestId(HEADER)).toHaveText('3 of 5 enabled')

    await app.mark()
    await app.chooseEnvironment('staging')
    await expect(app.page.getByTestId('flag-summary')).toBeVisible()
    await app.settle()
    expect(await app.requests('team-billing$')).toHaveLength(0)
  })
})

test.describe('6. toggle a flag', () => {
  test('from the list', async ({ app }) => {
    await openList(app)
    await app.configure({ delays: [{ match: 'PATCH', ms: 500 }] })
    await app.toggle('Dark mode').click()
    await expect(app.toggle('Dark mode')).not.toBeChecked({ timeout: 300 })
    await expect(app.page.getByTestId(HEADER)).toHaveText('2 of 5 enabled', {
      timeout: 300,
    })
    await expect(app.toggle('Dark mode')).toBeEnabled()
    await app.settle(1200)
    await expect(app.toggle('Dark mode')).not.toBeChecked()
    expect(await app.requestLines()).toEqual([
      'PATCH production/flags/dark-mode',
      'GET production/flags',
    ])
    expect(await app.everVisible('list-skeleton')).toBe(false)
    expect(await app.everVisible('list-stale')).toBe(false)
    expect(app.consoleErrors).toEqual([])
  })

  test('from the flag page', async ({ app }) => {
    await openFlag(app)
    await app.toggle('New checkout').click()
    await expect(app.toggle('New checkout')).not.toBeChecked({ timeout: 140 })
    await expect(app.page.getByTestId(HEADER)).toHaveText('2 of 5 enabled')
    await app.settle(1000)
    expect((await app.requestLines()).sort()).toEqual([
      'GET production/flags',
      'GET production/flags/checkout-v2',
      'PATCH production/flags/checkout-v2',
    ])
    expect(await app.everVisible('detail-skeleton')).toBe(false)
    expect(await app.everVisible('detail-stale')).toBe(false)
    expect(app.consoleErrors).toEqual([])
  })

  test('a failed save goes back', async ({ app }) => {
    await openList(app)
    await app.configure({
      failures: [{ match: 'PATCH', times: 1 }],
      delays: [{ match: 'PATCH', ms: 400 }],
    })
    await app.toggle('Dark mode').click()
    await expect(app.toggle('Dark mode')).not.toBeChecked({ timeout: 300 })
    await expect(app.toggle('Dark mode')).toBeChecked()
    await expect(app.page.getByText('Could not save')).toBeVisible()
    await expect(app.page.getByTestId(HEADER)).toHaveText('3 of 5 enabled')
    await app.settle()
    expect(await app.requests('GET')).toHaveLength(0)
  })
})

test('7. second toggle while the first refetch runs', async ({ app }) => {
  await openList(app)
  await app.configure({
    delays: [
      { match: 'GET', ms: 500 },
      { match: 'PATCH .*fast-search', ms: 900 },
    ],
  })
  await app.toggle('Dark mode').click()
  await expect.poll(() => app.requests('GET')).toHaveLength(1)

  // Record every value the second switch shows from the click onward.
  const second = app.toggle('Fast search index')
  await second.evaluate((input: HTMLInputElement) => {
    const seen: boolean[] = []
    Object.assign(window, { seen })
    input.click()
    const watch = () => {
      if (seen.at(-1) !== input.checked) seen.push(input.checked)
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  })
  await app.settle(2500)
  const seen = await app.page.evaluate(
    () => (window as unknown as { seen: boolean[] }).seen,
  )
  expect(await app.requests('PATCH')).toHaveLength(2)
  expect(seen).toEqual([true])
})

test('8. edit the description', async ({ app }) => {
  await openFlag(app)
  await app.page.getByRole('button', { name: 'Edit' }).click()
  await app.page.getByLabel('Description').fill('Rolled out')
  await app.page.getByRole('button', { name: 'Save' }).click()
  await expect(app.page.getByTestId('description')).toHaveText('Rolled out', {
    timeout: 140,
  })
  await app.settle(1000)
  expect(await app.requests('PATCH')).toHaveLength(1)
  expect(await app.requests('GET')).toHaveLength(2)
  expect(await app.everVisible('detail-skeleton')).toBe(false)
  expect(app.consoleErrors).toEqual([])
})

test.describe('9. audit log', () => {
  test('polls in place, pauses and stops', async ({ app }) => {
    await app.open('#/audit')
    await expect(app.page.getByTestId('audit-skeleton')).toBeVisible()
    await expect(app.page.getByTestId('audit')).toBeVisible()
    await app.mark()
    await app.addAudit('production', 'Someone changed something')
    await expect(app.page.getByText('Someone changed something')).toBeVisible()
    await app.settle(4300)
    expect((await app.requests('audit')).length).toBeGreaterThanOrEqual(2)
    expect((await app.requests('audit')).length).toBeLessThanOrEqual(3)
    expect(await app.everVisible('audit-polling')).toBe(true)

    await app.page.getByRole('button', { name: 'Pause' }).click()
    await app.settle(300)
    await app.mark()
    await app.settle(2500)
    expect(await app.requests('audit')).toHaveLength(0)
    await app.page.getByRole('button', { name: 'Resume' }).click()
    await expect.poll(() => app.requests('audit')).toHaveLength(1)
    expect(await app.everVisible('audit-skeleton')).toBe(false)

    await app.page.getByRole('link', { name: 'Flags' }).click()
    await app.settle(300)
    await app.mark()
    await app.settle(2500)
    expect(await app.requests('audit')).toHaveLength(0)
    expect(app.consoleErrors).toEqual([])
  })

  test('a failed poll keeps the rows', async ({ app }) => {
    await app.open('#/audit')
    await expect(app.page.getByTestId('audit')).toBeVisible()
    await app.mark()
    await app.configure({ failures: [{ match: 'audit', times: 1 }] })
    await expect(app.page.getByText('Last update failed')).toBeVisible()
    await expect(app.page.getByTestId('audit')).toBeVisible()
    await expect(app.page.getByText('Last update failed')).toBeHidden()
    expect(await app.everVisible('audit-skeleton')).toBe(false)
    expect(await app.everVisible('audit-error')).toBe(false)
  })

  test('environment change keeps the old rows', async ({ app }) => {
    await app.open('#/audit')
    await expect(app.page.getByTestId('audit')).toBeVisible()
    await app.mark()
    await app.configure({ delays: [{ match: 'staging', ms: 500 }] })
    await app.chooseEnvironment('staging')
    await expect(app.page.getByTestId('audit-stale')).toBeVisible()
    const rows = app.page.getByTestId('audit')
    await expect(rows).toHaveAttribute('data-env', 'production')
    await expect(rows).toHaveAttribute('data-env', 'staging')
    expect(await app.requests('staging/audit')).toHaveLength(1)
    expect(await app.everVisible('audit-skeleton')).toBe(false)
  })
})

test.describe('10. failure and retry', () => {
  test('usage panel', async ({ app }) => {
    await app.configure({ failures: [{ match: 'usage', times: 1 }] })
    await app.open('#/flags/checkout-v2')
    await expect(app.page.getByTestId('usage-error')).toBeVisible()
    await expect(app.page.getByTestId('rules')).toBeVisible()
    await app.settle(1000)
    expect(await app.requests('usage')).toHaveLength(1)
    await app.mark()
    await app.retry().click()
    await expect(app.page.getByTestId('usage')).toBeVisible()
    await app.settle()
    expect(await app.requestLines()).toEqual([
      'GET production/flags/checkout-v2/usage',
    ])
    expect(await app.everVisible('detail-skeleton')).toBe(false)
    expect(app.consoleErrors.filter((e) => !isExpectedFailureLog(e))).toEqual(
      [],
    )
  })

  test('flag', async ({ app }) => {
    await app.configure({
      failures: [{ match: 'flags/checkout-v2$', times: 1 }],
    })
    await app.open('#/flags/checkout-v2')
    await expect(app.page.getByTestId('detail-error')).toBeVisible()
    await app.settle(1000)
    expect(await app.requests('flags/checkout-v2$')).toHaveLength(1)
    await app.mark()
    await app.retry().click()
    await expect(app.page.getByTestId('rules')).toBeVisible()
    await app.settle()
    expect(await app.requests('flags/checkout-v2$')).toHaveLength(1)
  })

  test('flag list', async ({ app }) => {
    await app.configure({ failures: [{ match: 'flags', times: 1 }] })
    await app.open()
    await expect(app.page.getByTestId('list-error')).toBeVisible()
    await app.settle(1000)
    expect(await app.requests()).toHaveLength(1)
    await app.mark()
    await app.retry().click()
    await expect(app.table()).toBeVisible()
    await app.settle()
    expect(await app.requests()).toHaveLength(1)
    await expect(app.page.getByTestId(HEADER)).toHaveText('3 of 5 enabled')
  })
})

for (const screen of ['list', 'detail', 'audit'] as const) {
  test(`11. environment change while the API fails: ${screen}`, async ({
    app,
  }) => {
    const target = {
      list: { hash: '#/flags', content: 'flag-table', match: 'staging/flags$' },
      detail: {
        hash: '#/flags/checkout-v2',
        content: 'flag-summary',
        match: 'staging/flags/checkout-v2$',
      },
      audit: { hash: '#/audit', content: 'audit', match: 'staging/audit$' },
    }[screen]
    await app.open(target.hash)
    await expect(app.page.getByTestId(target.content)).toBeVisible()
    if (screen === 'audit') {
      await app.page.getByRole('button', { name: 'Pause' }).click()
    }
    await app.settle(300)
    await app.mark()
    await app.configure({ failures: [{ match: 'staging', times: 1000 }] })
    await app.chooseEnvironment('staging')
    await expect(app.page.getByTestId(`${screen}-error`)).toBeVisible()
    await app.settle(1500)
    expect(await app.requests(target.match)).toHaveLength(1)

    await app.mark()
    await app.chooseEnvironment('production')
    await expect(app.page.getByTestId(target.content)).toBeVisible()
    await app.settle()
    expect(await app.requestLines()).toEqual([])
  })
}

test.describe('15. recovery without pressing Retry', () => {
  test('audit log: polling continues after a failed first load', async ({
    app,
  }) => {
    await app.configure({ failures: [{ match: 'audit$', times: 1 }] })
    await app.open('#/audit')
    await expect(app.page.getByTestId('audit-error')).toBeVisible()
    await expect(app.page.getByTestId('audit')).toBeVisible()
  })

  test('audit log: leaving and coming back tries again', async ({ app }) => {
    await app.configure({ failures: [{ match: 'audit$', times: 1 }] })
    await app.open('#/audit')
    await expect(app.page.getByTestId('audit-error')).toBeVisible()
    await app.page.getByRole('link', { name: 'Flags', exact: true }).click()
    await expect(app.table()).toBeVisible()
    await app.page.getByRole('link', { name: 'Audit log' }).click()
    await expect(app.page.getByTestId('audit')).toBeVisible({ timeout: 1500 })
  })

  test('flag page: leaving and coming back tries again', async ({ app }) => {
    await app.configure({
      failures: [{ match: 'flags/checkout-v2$', times: 1 }],
    })
    await app.open('#/flags/checkout-v2')
    await expect(app.page.getByTestId('detail-error')).toBeVisible()
    await app.page.getByRole('link', { name: 'Flags', exact: true }).click()
    await expect(app.table()).toBeVisible()
    await app.page.getByRole('link', { name: 'New checkout' }).click()
    await expect(app.page.getByTestId('flag-summary')).toBeVisible()
  })
  test('flag list: leaving and coming back tries again', async ({ app }) => {
    await app.configure({
      failures: [{ match: 'production/flags$', times: 1 }],
    })
    await app.open()
    await expect(app.page.getByTestId('list-error')).toBeVisible()
    await app.page.getByRole('link', { name: 'Audit log' }).click()
    await expect(app.page.getByTestId('audit')).toBeVisible()
    await app.page.getByRole('link', { name: 'Flags', exact: true }).click()
    await expect(app.table()).toBeVisible({ timeout: 1500 })
  })
})

for (const match of ['rulesets', 'segments']) {
  test(`16. rules panel: retry after ${match} fails`, async ({
    app,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === 'query',
      'The old panel has no error state: it shows its skeleton forever.',
    )
    await app.configure({ failures: [{ match, times: 1 }] })
    await app.open('#/flags/checkout-v2')
    await expect(app.page.getByTestId('rules-error')).toBeVisible()
    await expect(app.page.getByTestId('usage')).toBeVisible()
    await app.settle()
    await app.mark()
    await app.retry().click()
    await expect(app.page.getByTestId('rules')).toBeVisible()
    await app.settle()
    const lines = await app.requestLines()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain(match)
  })
}
