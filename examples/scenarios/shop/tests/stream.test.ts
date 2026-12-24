import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, test, waitForHydration } from './helpers.ts'

const PORT = 4343
const PROXY = `http://localhost:${PORT}`
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Forwards everything to the app, and stops for a while (or for good) at a chosen place in the
 * HTML, the way a slow or broken connection would. Server timing varies, so it asks for the page
 * until one response has such a place, up to 40 times.
 */
async function startProxy(
  findStop: (html: string) => number,
  then: 'wait' | 'disconnect',
) {
  const proxy = { stops: 0, close: () => {} }
  const server = createServer(async (req, res) => {
    const load = () =>
      fetch(`http://localhost:4340${req.url}`, {
        headers: {
          cookie: req.headers.cookie ?? '',
          accept: req.headers.accept ?? '*/*',
          'user-agent': req.headers['user-agent'] ?? '',
        },
      })
    let page = await load()
    const type = page.headers.get('content-type') ?? ''
    res.setHeader('content-type', type)
    if (!type.includes('text/html')) {
      res.end(Buffer.from(await page.arrayBuffer()))
      return
    }
    let html = await page.text()
    for (let i = 0; i < 40 && findStop(html) < 0; i++) {
      page = await load()
      html = await page.text()
    }
    const stop = findStop(html)
    if (stop < 0) {
      res.end(html)
      return
    }
    proxy.stops++
    res.write(html.slice(0, stop))
    await wait(1000)
    if (then === 'disconnect') res.destroy()
    else res.end(html.slice(stop))
  })
  server.listen(PORT)
  await once(server, 'listening')
  proxy.close = () => {
    server.closeAllConnections()
    server.close()
  }
  return proxy
}

/** Just before the script with the related products' data, if their HTML came first. */
const betweenRelatedHtmlAndData = (html: string) => {
  const list = html.indexOf('data-testid="related"')
  const data = html.indexOf('endpointName:"getRelated"')
  return list < 0 || data < list ? -1 : html.lastIndexOf('<script', data)
}

/** Just before the script with the reviews. */
const beforeReviews = (html: string) => {
  const reviews = html.indexOf('Good value')
  return reviews < 0 ? -1 : html.lastIndexOf('<script', reviews)
}

test('data of a fast query arrives before the HTML that uses it', async ({
  visitor,
}) => {
  await visitor.setRules({ path: '/products/mugs-9/reviews', delay: 300 })
  for (let i = 0; i < 10; i++) {
    const { html } = await visitor.readHtml(
      'http://localhost:4340/product/mugs-9',
    )
    const data = html.indexOf('endpointName:"getRelated"')
    expect(data).toBeGreaterThan(0)
    expect(data).toBeLessThan(html.indexOf('data-testid="related"'))
  }
})

test('a connection that stalls after the HTML of a fast query', async ({
  page,
  visitor,
  problems,
}) => {
  await visitor.setRules(
    { path: '/products/mugs-10/reviews', delay: 200 },
    { path: '/products/mugs-10/related', delay: 0 },
  )
  const proxy = await startProxy(betweenRelatedHtmlAndData, 'wait')
  try {
    await page.goto(`${PROXY}/product/mugs-10`)
    await waitForHydration(page)
    await expect(page.getByTestId('review')).toHaveCount(2)
    await expect(page.getByTestId('related')).toHaveCount(3)
    await page.waitForTimeout(300)
    const requests = await visitor.requests('browser')
    expect(requests.filter((r) => !r.endsWith('stock-stream'))).toEqual([])
    expect(problems).toEqual([])
  } finally {
    proxy.close()
  }
})

// Not a wish, but what happens today: the promise in the payload never settles, so nothing tells
// RTK Query to give up or to ask for the reviews itself.
test('a connection that breaks while the reviews are pending leaves them loading', async ({
  page,
  visitor,
}) => {
  await visitor.setRules({ path: '/products/mugs-8/reviews', delay: 300 })
  const proxy = await startProxy(beforeReviews, 'disconnect')
  try {
    await page
      .goto(`${PROXY}/product/mugs-8`, { waitUntil: 'commit' })
      .catch(() => {})
    await waitForHydration(page)
    expect(proxy.stops).toBe(1)
    await visitor.setRules()
    await page.waitForTimeout(3000)
    await expect(page.getByTestId('price')).toBeVisible()
    await expect(page.getByText('Loading reviews')).toBeVisible()

    // Leaving and coming back inside the app does not help either
    await page.getByRole('link', { name: 'All mugs' }).click()
    await expect(page.getByTestId('product')).toHaveCount(8)
    await page.getByRole('link', { name: 'mugs no. 8', exact: true }).click()
    await expect(page.getByTestId('price')).toBeVisible()
    await page.waitForTimeout(1000)
    await expect(page.getByText('Loading reviews')).toBeVisible()
    expect(await visitor.requests('browser')).not.toContain(
      'GET /products/mugs-8/reviews',
    )
  } finally {
    proxy.close()
  }
})
