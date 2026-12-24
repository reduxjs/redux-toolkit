import type { Page } from '@playwright/test'
import { allParallel, expect, test, unexpectedErrors, urls } from './helpers.ts'

const list = (page: Page) => page.getByTestId('build-list')
const rows = (page: Page) => list(page).locator('.row')
const status = (page: Page) => page.getByLabel('Status')
const row = (page: Page, id: string) =>
  list(page).locator('.row', { hasText: id })
const header = (page: Page) => page.getByTestId('build-header')
const tests = (page: Page) => page.getByTestId('test-results')
const pane = (page: Page) =>
  page.getByRole('region', { name: 'Build', exact: true })
const listPane = (page: Page) => page.getByRole('region', { name: 'Builds' })

const openList = async (page: Page, url = '/') => {
  await page.goto(url)
  await expect(rows(page).first()).toBeVisible()
}

const openBuild = async (page: Page, id = 'b-1001') => {
  await openList(page, `/builds/${id}`)
  await expect(tests(page)).toBeVisible()
}

test('1: opening the list sends one request', async ({ page, app }) => {
  const requests = await app.requestsDuring(() => openList(page))
  expect(urls(requests)).toEqual(['GET /api/builds?cursor=0'])
  expect(await app.sighted('list-skeleton')).toBe(1)
  await expect(rows(page)).toHaveCount(20)
  expect(unexpectedErrors(app)).toEqual([])
})

test('2: a link to a build starts all requests together @dev', async ({
  page,
  app,
}) => {
  const requests = await app.requestsDuring(async () => {
    await page.goto('/builds/b-1001?status=failed')
    await expect(header(page)).toBeVisible()
    await expect(page.getByTestId('tests-skeleton')).toBeVisible()
    await expect(tests(page)).toBeVisible()
  })
  expect(urls(requests)).toEqual([
    'GET /api/builds/b-1001',
    'GET /api/builds/b-1001/tests',
    'GET /api/builds?status=failed&cursor=0',
  ])
  expect(allParallel(requests)).toBe(true)
  expect(unexpectedErrors(app)).toEqual([])
})

test('3: scrolling loads each page once and keeps the rows', async ({
  page,
  app,
}) => {
  await openList(page)
  await app.clearSightings()
  let scrolledTo = 0
  const requests = await app.requestsDuring(async () => {
    scrolledTo = await listPane(page).evaluate((el) => {
      el.scrollTo(0, el.scrollHeight)
      return el.scrollTop
    })
    await expect(rows(page)).toHaveCount(40)
  })
  expect(urls(requests)).toEqual(['GET /api/builds?cursor=20'])
  expect(await app.sighted('list-skeleton')).toBe(0)
  expect(scrolledTo).toBeGreaterThan(0)
  expect(await listPane(page).evaluate((el) => el.scrollTop)).toBe(scrolledTo)
})

test('3: a failed page keeps the rows and can be retried', async ({
  page,
  app,
}) => {
  await openList(page)
  await app.control({ rules: [{ match: 'cursor=20', status: 500, times: 1 }] })
  const failed = await app.requestsDuring(async () => {
    await listPane(page).evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(page.getByText('Load more failed.')).toBeVisible()
  })
  expect(failed).toHaveLength(1)
  await expect(rows(page)).toHaveCount(20)
  await page.getByRole('button', { name: 'Load more again' }).click()
  await expect(rows(page)).toHaveCount(40)
})

test('4: changing a filter keeps the old rows until the new ones arrive @dev', async ({
  page,
  app,
}) => {
  await openBuild(page)
  await app.control({ rules: [{ match: 'status=failed', delay: 800 }] })
  await app.clearSightings()
  const requests = await app.requestsDuring(async () => {
    await status(page).selectOption('failed')
    await expect(status(page)).toHaveValue('failed', { timeout: 300 })
    await expect(page).toHaveURL(/status=failed/, { timeout: 300 })
    await expect(list(page)).toHaveAttribute('data-pending', 'true', {
      timeout: 300,
    })
    await expect(row(page, 'b-1000')).toBeVisible()
    await expect(row(page, 'b-1000')).toHaveCount(0)
    await expect(list(page)).toHaveAttribute('data-pending', 'false')
  })
  expect(urls(requests)).toEqual(['GET /api/builds?status=failed&cursor=0'])
  expect(await app.sighted('list-skeleton')).toBe(0)
  expect(unexpectedErrors(app)).toEqual([])
})

test('4: typing in the search box shows each letter at once', async ({
  page,
  app,
}) => {
  await openList(page)
  await app.control({ rules: [{ match: 'q=', delay: 600 }] })
  const search = page.getByLabel('Search')
  await search.pressSequentially('cart', { delay: 40 })
  await expect(search).toHaveValue('cart', { timeout: 200 })
  await expect(row(page, 'b-1000')).toHaveCount(0)
  await expect(row(page, 'b-1001')).toBeVisible()
  expect(await app.sighted('list-skeleton')).toBe(1)
})

test('5: quick filter changes end on the last filter', async ({
  page,
  app,
}) => {
  await openList(page)
  await app.control({
    rules: [
      { match: 'status=passed', delay: 1200 },
      { match: 'status=failed', delay: 700 },
      { match: 'status=running', delay: 200 },
    ],
  })
  await app.clearSightings()
  const requests = await app.requestsDuring(async () => {
    await status(page).selectOption('passed')
    await status(page).selectOption('failed')
    await status(page).selectOption('running')
    await expect(row(page, 'b-1003')).toBeVisible()
    await expect(rows(page).first()).toContainText('b-1003')
  }, 1500)
  expect(urls(requests)).toEqual([
    'GET /api/builds?status=failed&cursor=0',
    'GET /api/builds?status=passed&cursor=0',
    'GET /api/builds?status=running&cursor=0',
  ])
  await expect(rows(page).first()).toContainText('b-1003')
  await expect(list(page)).toHaveAttribute('data-pending', 'false')
  expect(await app.sighted('list-skeleton')).toBe(0)
})

test('6: back and forward use the cached filters', async ({ page, app }) => {
  await openList(page)
  await status(page).selectOption('failed')
  await expect(rows(page).first()).toContainText('b-1001')
  await status(page).selectOption('running')
  await expect(rows(page).first()).toContainText('b-1003')
  await app.clearSightings()
  const requests = await app.requestsDuring(async () => {
    await page.goBack()
    await expect(rows(page).first()).toContainText('b-1001')
    await expect(status(page)).toHaveValue('failed')
    await page.goBack()
    await expect(rows(page).first()).toContainText('b-1000')
    await expect(status(page)).toHaveValue('')
    await page.goForward()
    await expect(rows(page).first()).toContainText('b-1001')
    await expect(status(page)).toHaveValue('failed')
  })
  expect(requests).toEqual([])
  expect(await app.sighted('list-skeleton')).toBe(0)
})

test('6: back to a filter that is not cached marks the old rows', async ({
  page,
  app,
}) => {
  await openList(page, '/?status=failed')
  await status(page).selectOption('running')
  await expect(rows(page).first()).toContainText('b-1003')
  await page.reload()
  await expect(rows(page).first()).toContainText('b-1003')
  await app.control({ rules: [{ match: 'status=failed', delay: 800 }] })
  await app.clearSightings()
  await page.goBack()
  await expect(status(page)).toHaveValue('failed', { timeout: 300 })
  await expect(list(page)).toHaveAttribute('data-pending', 'true', {
    timeout: 300,
  })
  await expect(rows(page).first()).toContainText('b-1001')
  expect(await app.sighted('list-skeleton')).toBe(0)
})

test('7: a failed filter request is sent once and can be retried @dev', async ({
  page,
  app,
}) => {
  await openBuild(page)
  await app.control({ rules: [{ match: 'status=failed', status: 500 }] })
  const failed = await app.requestsDuring(async () => {
    await status(page).selectOption('failed')
    await page.waitForTimeout(1500)
  })
  expect.soft(failed).toHaveLength(1)
  await expect(listPane(page).getByRole('alert')).toBeVisible({
    timeout: 1000,
  })
  await expect(header(page)).toBeVisible()

  await app.control({ rules: [] })
  const retried = await app.requestsDuring(async () => {
    await listPane(page).getByRole('button', { name: 'Try again' }).click()
    await expect(rows(page).first()).toContainText('b-1001')
  })
  expect(retried).toHaveLength(1)
})

test('7: another filter recovers from the error', async ({ page, app }) => {
  await openList(page)
  await app.control({ rules: [{ match: 'status=failed', status: 500 }] })
  await status(page).selectOption('failed')
  await expect(listPane(page).getByRole('alert')).toBeVisible({
    timeout: 2000,
  })
  await status(page).selectOption('running')
  await expect(rows(page).first()).toContainText('b-1003')
})

test('8: selecting another build shows a skeleton in the pane at once @dev', async ({
  page,
  app,
}) => {
  await openBuild(page)
  await app.control({ rules: [{ match: 'b-1002$', delay: 600 }] })
  await app.clearSightings()
  const requests = await app.requestsDuring(async () => {
    await row(page, 'b-1002').click()
    await expect(row(page, 'b-1002')).toHaveAttribute('aria-current', 'page', {
      timeout: 300,
    })
    await expect(page.getByTestId('build-skeleton')).toBeVisible({
      timeout: 300,
    })
    await expect(header(page)).toContainText('b-1002')
    await expect(tests(page)).toBeVisible()
  })
  expect(urls(requests)).toEqual([
    'GET /api/builds/b-1002',
    'GET /api/builds/b-1002/tests',
  ])
  expect(allParallel(requests)).toBe(true)
  expect(await app.sighted('list-skeleton')).toBe(0)

  await app.clearSightings()
  const cached = await app.requestsDuring(async () => {
    await row(page, 'b-1001').click()
    await expect(header(page)).toContainText('b-1001')
  })
  expect(cached).toEqual([])
  expect(await app.sighted('build-skeleton')).toBe(0)
  expect(unexpectedErrors(app)).toEqual([])
})

test('8: clicking three rows quickly ends on the third', async ({
  page,
  app,
}) => {
  await openList(page)
  await app.control({ rules: [{ match: 'b-1001$', delay: 1000 }] })
  await row(page, 'b-1001').click()
  await row(page, 'b-1002').click()
  await row(page, 'b-1004').click()
  await expect(header(page)).toContainText('b-1004')
  await page.waitForTimeout(1200)
  await expect(header(page)).toContainText('b-1004')
})

test('9: a deleted build is requested once and shows an error in the pane @dev', async ({
  page,
  app,
}) => {
  await openBuild(page)
  const requests = await app.requestsDuring(async () => {
    await row(page, 'b-1003').click()
    await page.waitForTimeout(1500)
  })
  expect
    .soft(urls(requests))
    .toEqual(['GET /api/builds/b-1003', 'GET /api/builds/b-1003/tests'])
  await expect(pane(page)).toContainText('This build no longer exists.', {
    timeout: 1000,
  })
  await expect(
    pane(page).getByRole('button', { name: 'Try again' }),
  ).toHaveCount(0)
  await expect(rows(page)).toHaveCount(20)

  await row(page, 'b-1002').click()
  await expect(header(page)).toContainText('b-1002')
})

test('10: a failed build can be retried', async ({ page, app }) => {
  await openList(page)
  await app.control({ rules: [{ match: 'b-1002$', status: 500, times: 1 }] })
  const failed = await app.requestsDuring(async () => {
    await row(page, 'b-1002').click()
    await expect(pane(page).getByRole('alert')).toContainText(
      'Could not load the build.',
    )
  }, 1200)
  expect(urls(failed)).toEqual([
    'GET /api/builds/b-1002',
    'GET /api/builds/b-1002/tests',
  ])
  const retried = await app.requestsDuring(async () => {
    await pane(page).getByRole('button', { name: 'Try again' }).click()
    await expect(header(page)).toContainText('b-1002')
  })
  expect(urls(retried)).toEqual(['GET /api/builds/b-1002'])
})

test('11: failed test results leave the build header in place', async ({
  page,
  app,
}) => {
  await app.control({ rules: [{ match: '/tests', status: 500, times: 1 }] })
  await openList(page, '/builds/b-1001')
  await expect(pane(page).getByRole('alert')).toContainText(
    'Could not load the test results.',
  )
  await expect(header(page)).toBeVisible()
  const retried = await app.requestsDuring(async () => {
    await pane(page).getByRole('button', { name: 'Try again' }).click()
    await expect(tests(page)).toBeVisible()
  })
  expect(urls(retried)).toEqual(['GET /api/builds/b-1001/tests'])
})

test('12: hovering starts the log, so the dialog opens complete @dev', async ({
  page,
  app,
}) => {
  await openBuild(page)
  const requests = await app.requestsDuring(async () => {
    await page.getByRole('button', { name: 'View log' }).hover()
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'View log' }).click()
    await expect(page.getByRole('dialog')).toContainText('compile')
  })
  expect(urls(requests)).toEqual(['GET /api/builds/b-1001/log'])
  expect(await app.sighted('log-skeleton')).toBe(0)

  const reopened = await app.requestsDuring(async () => {
    await page.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'View log' }).click()
    await expect(page.getByRole('dialog')).toContainText('compile')
  })
  expect(reopened).toEqual([])
})

test('12: clicking before the hover request finishes sends no second request', async ({
  page,
  app,
}) => {
  await openBuild(page)
  const requests = await app.requestsDuring(async () => {
    await page.getByRole('button', { name: 'View log' }).click()
    await expect(page.getByTestId('log-skeleton')).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText('compile')
  })
  expect(urls(requests)).toEqual(['GET /api/builds/b-1001/log'])
})

test('12: a failed log is retried inside the dialog', async ({ page, app }) => {
  await openBuild(page)
  await app.control({ rules: [{ match: '/log', status: 500 }] })
  const failed = await app.requestsDuring(async () => {
    await page.getByRole('button', { name: 'View log' }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  })
  expect(failed).toHaveLength(1)
  await app.control({ rules: [] })
  const retried = await app.requestsDuring(async () => {
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('dialog')).toContainText('compile')
  })
  expect(retried).toHaveLength(1)
  await expect(header(page)).toBeVisible()
})

test('13: rerunning a build refreshes the page in place @dev', async ({
  page,
  app,
}) => {
  await openBuild(page)
  await listPane(page).evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(rows(page)).toHaveCount(40)
  await app.clearSightings()
  const requests = await app.requestsDuring(async () => {
    await page.getByRole('button', { name: 'Rerun build' }).click()
    await expect(header(page)).toContainText('running, attempt 2')
    await expect(tests(page)).toContainText('attempt 2')
    await expect(row(page, 'b-1001')).toContainText('running')
  }, 800)
  expect(urls(requests)).toEqual([
    'GET /api/builds/b-1001',
    'GET /api/builds/b-1001/tests',
    'GET /api/builds?cursor=0',
    'GET /api/builds?cursor=20',
    'POST /api/builds/b-1001/rerun',
  ])
  for (const id of ['list-skeleton', 'build-skeleton', 'tests-skeleton']) {
    expect(await app.sighted(id)).toBe(0)
  }
  expect(unexpectedErrors(app)).toEqual([])
})

test('13: a failed refresh keeps the old build on screen', async ({
  page,
  app,
}) => {
  await openBuild(page)
  await app.control({ rules: [{ match: 'GET .*b-1001$', status: 500 }] })
  await page.getByRole('button', { name: 'Rerun build' }).click()
  await expect(page.getByText('Could not refresh this build.')).toBeVisible()
  await expect(header(page)).toContainText('b-1001')
})

test('a caught error is reported to the console once', async ({
  page,
  app,
}) => {
  await openList(page)
  await row(page, 'b-1003').click()
  await expect(pane(page)).toContainText('This build no longer exists.')
  expect(unexpectedErrors(app)).toHaveLength(1)
})
