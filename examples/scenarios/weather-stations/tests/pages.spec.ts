import { accountsApi } from '../src/services/accountsApi'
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

test('the installed RTK has the hydration functions', () => {
  expect(typeof accountsApi.util.hydrate).toBe('function')
  expect(typeof accountsApi.util.dehydrate).toBe('function')
})

test.describe('station list', () => {
  test('signed out: one request per query on the server, none in the browser', async ({
    page,
  }) => {
    const response = await page.goto('/')
    const html = visibleHtml(await response!.text())
    for (const name of ['Alder Point', 'Bear Lake', 'Frost Ridge', 'Gull Rock'])
      expect(html).toContain(name)
    expect(html).toContain('Not signed in')
    await settle(page)
    expect(await api.requests('server')).toEqual(['GET /me', 'GET /stations'])
    expect(await api.requests('browser')).toEqual([])
  })

  test('signed in: both slices hydrate', async ({ page, context }) => {
    await signInAs(context, 'alice')
    const response = await page.goto('/')
    const html = visibleHtml(await response!.text())
    expect(html).toContain('Signed in as Alice Ames')
    expect(html).toContain('Save Bear Lake')
    await expect(
      page.getByRole('button', { name: 'Save Bear Lake' }),
    ).toBeVisible()
    await settle(page)
    expect(await api.requests('server')).toEqual([
      'GET /me',
      'GET /saved',
      'GET /stations',
    ])
    expect(await api.requests('browser')).toEqual([])
  })
})

test.describe('static station page', () => {
  test('three hours old: shows the old notice, then the new one', async ({
    page,
    context,
  }) => {
    await signInAs(context, 'alice')
    await api.notice('alder-point', 'Closed for repairs')
    await shiftBrowserClock(page, 3 * HOURS)
    await recordText(page)

    const response = await page.goto('/stations/alder-point')
    const html = await response!.text()
    expect(visibleHtml(html)).toContain('Open all winter')
    expect(html).not.toContain('Alice')

    await expect(page.getByTestId('notice')).toHaveText('Closed for repairs')
    await expect(page.getByText('Signed in as Alice Ames')).toBeVisible()
    await settle(page)
    expect((await seenText(page)).join('\n')).not.toContain('Loading station')
    expect(await api.requests('server')).toEqual([])
    expect(await api.requests('browser')).toEqual([
      'GET /me',
      'GET /stations/alder-point',
    ])
  })

  test('three hours old with no age limit: the old notice stays', async ({
    page,
  }) => {
    await api.notice('alder-point', 'Closed for repairs')
    await shiftBrowserClock(page, 3 * HOURS)
    await page.goto('/experiments/docs-static')
    await settle(page)
    await expect(page.getByTestId('notice')).toHaveText('Open all winter')
    expect(await api.requests('browser')).toEqual(['GET /me'])
  })

  test('just built: no station request in the browser', async ({
    page,
    request,
  }) => {
    await request.get('/api/revalidate?path=/stations/gull-rock')
    await page.goto('/stations/gull-rock')
    await expect(page.getByText('Boat access only')).toBeVisible()
    await settle(page)
    expect(await api.requests('server')).toEqual(['GET /stations/gull-rock'])
    expect(await api.requests('browser')).toEqual(['GET /me'])
  })

  test('a rebuild while the API fails keeps the last good page', async ({
    page,
    request,
  }) => {
    await api.rules({ 'GET /stations/bear-lake': { status: 503 } })
    const rebuild = await request.get(
      '/api/revalidate?path=/stations/bear-lake',
    )
    expect(await rebuild.json()).toEqual({ revalidated: false })
    const response = await page.goto('/stations/bear-lake')
    expect(visibleHtml(await response!.text())).toContain(
      'Road closed until May',
    )
  })
})

test.describe('saved stations', () => {
  test('first HTML has this user only, with no browser requests', async ({
    page,
    context,
  }) => {
    await signInAs(context, 'alice')
    const response = await page.goto('/saved')
    const html = visibleHtml(await response!.text())
    expect(html).toContain('Alder Point: alice-private-note')
    expect(html).toContain('Alice Ames')
    await settle(page)
    expect(await api.requests('server')).toEqual([
      'GET /me',
      'GET /saved',
      'GET /stations',
    ])
    expect(await api.requests('browser')).toEqual([])
  })

  test('100 requests at once for two users never mix', async ({ request }) => {
    await api.rules({ 'GET /saved': { delay: 60 }, 'GET /me': { delay: 20 } })
    const users = ['alice', 'bob']
    const pages = await Promise.all(
      Array.from({ length: 100 }, async (_, index) => {
        const user = users[index % 2]
        const response = await request.get('/saved', {
          headers: { cookie: `session=session-${user}` },
        })
        return { user, html: await response.text() }
      }),
    )
    for (const { user, html } of pages) {
      const other = user === 'alice' ? 'bob' : 'alice'
      expect(html).toContain(`${user}-private-note`)
      expect(html.toLowerCase()).not.toContain(other)
    }
  })

  test('shared caches may not store it', async ({ request }) => {
    const headers = { cookie: 'session=session-alice' }
    const html = await request.get('/saved', { headers })
    const buildId = /"buildId":"([^"]+)"/.exec(await html.text())![1]
    const data = await request.get(`/_next/data/${buildId}/saved.json`, {
      headers,
    })
    expect(await data.text()).toContain('alice-private-note')
    const list = await request.get('/', { headers })
    for (const response of [html, data, list]) {
      expect(response.headers()['cache-control']).toContain('private')
      expect(response.headers()['cache-control']).toContain('no-store')
    }
  })

  test('signed out: redirects', async ({ request }) => {
    const response = await request.get('/saved', { maxRedirects: 0 })
    expect(response.status()).toBe(307)
    expect(response.headers().location).toBe('/sign-in')
  })

  test('changing user without a reload never shows the first user', async ({
    page,
    context,
  }) => {
    await signInAs(context, 'alice')
    await recordText(page)
    await page.goto('/saved')
    await expect(page.getByText('alice-private-note')).toBeVisible()
    await settle(page)
    await api.clearLog()

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByText('Not signed in')).toBeVisible()
    await settle(page)
    // Clearing the cache makes the still open saved page ask again. The API answers 401.
    expect(await api.requests('browser')).toEqual([
      'GET /me',
      'GET /saved',
      'POST /sign-out',
    ])

    await forgetText(page)
    await page.getByRole('button', { name: 'Bob' }).click()
    await expect(page.getByText('bob-private-note')).toBeVisible()
    await expect(page.getByText('Signed in as Bob Birch')).toBeVisible()
    await settle(page)
    // "Alice" alone is also the label of a sign-in button
    const seen = (await seenText(page)).join('\n')
    expect(seen).not.toContain('Alice Ames')
    expect(seen).not.toContain('alice-private-note')
  })
})
