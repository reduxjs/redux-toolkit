import {
  HOURS,
  api,
  expect,
  forgetText,
  recordText,
  seenText,
  settle,
  shiftBrowserClock,
  signInAs,
  test,
  visibleHtml,
} from './helpers'

const LIVE = '/stations/alder-point/live'
const FAILING = '/stations/frost-ridge/live'

test.describe('live readings', () => {
  test('polls after hydration, and stops when the page closes', async ({
    page,
  }) => {
    await recordText(page)
    const response = await page.goto(LIVE)
    const loadedAt = Date.now()
    expect(visibleHtml(await response!.text())).toContain('10.1 °C (reading 1)')
    await settle(page)
    expect(await api.requests('browser')).toEqual([])

    await expect(page.getByTestId('reading')).toContainText('(reading 3)', {
      timeout: 6000,
    })
    const polls = (await api.log()).filter((e) => e.side === 'browser')
    expect(polls.map((e) => e.path)).toEqual([
      '/readings/alder-point',
      '/readings/alder-point',
    ])
    expect(polls[0].at - loadedAt).toBeGreaterThan(1500)
    expect(polls[0].at - loadedAt).toBeLessThan(3000)
    expect(polls[1].at - polls[0].at).toBeGreaterThan(1800)
    expect((await seenText(page)).join('\n')).not.toContain('Loading')

    await page.getByRole('link', { name: 'Stations' }).click()
    await expect(
      page.getByRole('heading', { name: 'Weather stations' }),
    ).toBeVisible()
    await api.clearLog()
    await page.waitForTimeout(4500)
    expect(await api.log()).toEqual([])
  })

  test('slow service: page arrives without the reading, browser fetches it once', async ({
    page,
  }) => {
    await api.rules({ 'GET /readings/alder-point': { delay: 4000, times: 1 } })
    const start = Date.now()
    const response = await page.goto(LIVE)
    expect(Date.now() - start).toBeLessThan(3000)
    const html = visibleHtml(await response!.text())
    expect(html).toContain('Alder Point')
    expect(html).toContain('Loading reading')
    await api.rules({})
    await expect(page.getByTestId('reading')).toContainText('°C', {
      timeout: 6000,
    })
    expect(await api.requests('server')).toContain('GET /readings/alder-point')
    expect(await api.requests('browser')).toEqual(['GET /readings/alder-point'])
  })
})

test.describe('failed reading', () => {
  test('one automatic retry that works replaces the error', async ({ page }) => {
    await api.rules({ 'GET /readings/frost-ridge': { status: 503, times: 1 } })
    await recordText(page)
    const response = await page.goto(FAILING)
    const html = await response!.text()
    expect(visibleHtml(html)).toContain('Frost Ridge')
    expect(visibleHtml(html)).toContain('Reading unavailable')
    expect(html).not.toContain('db-internal')
    await expect(page.getByTestId('reading')).toContainText('°C')
    await settle(page)
    expect(await api.requests('browser')).toEqual(['GET /readings/frost-ridge'])
    // The error from the server is replaced by a loading state before the reading
    const seen = (await seenText(page)).map((text) =>
      /Reading unavailable|Loading reading|°C/.exec(text)?.[0],
    )
    expect(seen).toEqual(['Reading unavailable', 'Loading reading', '°C'])
  })

  test('a retry that fails keeps the error, and the button recovers', async ({
    page,
  }) => {
    await api.rules({ 'GET /readings/frost-ridge': { status: 503 } })
    await page.goto(FAILING)
    await settle(page)
    await expect(page.getByTestId('reading')).toContainText(
      'Reading unavailable',
    )
    expect(await api.requests('browser')).toEqual(['GET /readings/frost-ridge'])
    await api.rules({})
    await api.clearLog()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByTestId('reading')).toContainText('°C')
    expect(await api.requests('browser')).toEqual(['GET /readings/frost-ridge'])
  })
})

test.describe('navigation', () => {
  test('list, station, Back: no browser requests for the list', async ({
    page,
  }) => {
    await shiftBrowserClock(page, 3 * HOURS)
    await page.goto('/')
    await settle(page)
    await api.clearLog()
    await recordText(page)
    await page.getByRole('link', { name: 'Bear Lake' }).click()
    await expect(page.getByTestId('notice')).toHaveText('Road closed until May')
    await settle(page)
    expect(await api.requests('server')).toEqual([])
    expect(await api.requests('browser')).toEqual(['GET /stations/bear-lake'])

    await api.clearLog()
    await page.goBack()
    await expect(
      page.getByRole('heading', { name: 'Weather stations' }),
    ).toBeVisible()
    await settle(page)
    expect(await api.requests('browser')).toEqual([])
    expect(await api.requests('server')).toEqual(['GET /me', 'GET /stations'])
  })

  for (const [name, clock] of [
    ['browser clock three hours ahead', 3 * HOURS],
    ['browser clock two minutes behind', -2 * 60 * 1000],
  ] as const) {
    test(`Back to a static page keeps the newer notice (${name})`, async ({
      page,
      request,
    }) => {
      if (clock < 0) {
        // Rebuild, so the page's data is seconds old on the server
        await request.get('/api/revalidate?path=/stations/alder-point')
      }
      await shiftBrowserClock(page, clock)
      await recordText(page)
      await page.goto('/')
      await api.notice('alder-point', 'Closed for repairs')
      await page.getByRole('link', { name: 'Alder Point' }).click()
      if (clock < 0) {
        // Not old enough to update by itself
        await expect(page.getByTestId('notice')).toHaveText('Open all winter')
        await page.getByRole('button', { name: 'Check again' }).click()
      }
      await expect(page.getByTestId('notice')).toHaveText('Closed for repairs')
      await page.goBack()
      await expect(
        page.getByRole('heading', { name: 'Weather stations' }),
      ).toBeVisible()
      await forgetText(page)
      await page.goForward()
      await expect(page.getByTestId('notice')).toBeVisible()
      await settle(page)
      expect((await seenText(page)).join('\n')).not.toContain('Open all winter')
    })
  }
})

test('Back after the cache entry has expired shows the old page data, then updates', async ({
  page,
}) => {
  await shiftBrowserClock(page, 3 * HOURS)
  await recordText(page)
  await api.notice('alder-point', 'Closed for repairs')
  await page.goto('/stations/alder-point')
  await expect(page.getByTestId('notice')).toHaveText('Closed for repairs')
  await page.getByRole('link', { name: 'Stations' }).click()
  await expect(
    page.getByRole('heading', { name: 'Weather stations' }),
  ).toBeVisible()
  // Longer than the default `keepUnusedDataFor` of 60 seconds
  await page.clock.fastForward(65_000)
  await forgetText(page)
  await page.goBack()
  await expect(page.getByTestId('notice')).toHaveText('Closed for repairs')
  const seen = (await seenText(page)).join('\n')
  expect(seen).toContain('Open all winter')
  expect(seen).not.toContain('Loading station')
})

test.describe('newer browser data against a new server payload', () => {
  test('save, then open the saved page', async ({ page, context }) => {
    await signInAs(context, 'alice')
    await page.goto('/')
    await page.getByRole('button', { name: 'Save Bear Lake' }).click()
    await expect(page.getByText('Saved', { exact: true })).toHaveCount(3)
    expect(await api.requests('browser')).toEqual([
      'GET /saved',
      'POST /saved/bear-lake',
    ])
    await page.getByRole('link', { name: 'Saved' }).click()
    await expect(page.getByText('Bear Lake: alice-new-note')).toBeVisible()
  })

  test('save while a slow navigation to the saved page is running', async ({
    page,
    context,
  }) => {
    await signInAs(context, 'alice')
    await page.goto('/')
    await settle(page)
    await api.rules({ 'GET /saved': { delay: 2500 } })
    await api.clearLog()
    await page.getByRole('link', { name: 'Saved' }).click()
    await expect
      .poll(() => api.requests('server'))
      .toContain('GET /saved')
    await api.rules({})
    await page.getByRole('button', { name: 'Save Bear Lake' }).click()
    // The browser's own refetch finishes before the page's data arrives
    await expect
      .poll(() => api.requests('browser'))
      .toEqual(['GET /saved', 'POST /saved/bear-lake'])
    await expect(
      page.getByRole('heading', { name: 'Saved stations' }),
    ).toBeVisible()
    await settle(page)
    await expect(page.getByText('Bear Lake: alice-new-note')).toBeVisible()
  })
})
