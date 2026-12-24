import {
  DOCS_SETUP,
  expect,
  setStock,
  test,
  waitForHydration,
  type Visitor,
} from './helpers.ts'

const count = (requests: string[], request: string) =>
  requests.filter((r) => r === request).length

/** Browser requests, without the live stock stream that every product page opens. */
const dataRequests = async (visitor: Visitor) =>
  (await visitor.requests('browser')).filter((r) => !r.endsWith('stock-stream'))

test.describe('category', () => {
  test('first page is in the HTML and is not requested again', async ({
    page,
    visitor,
    problems,
  }) => {
    const { html } = await visitor.readHtml(
      'http://localhost:4340/category/mugs',
    )
    expect(html.match(/data-testid="product"/g)).toHaveLength(8)
    expect(html).toContain(`${visitor.name}&#x27;s cart: 0 items`)
    expect(await visitor.requests('server')).toEqual([
      'GET /cart',
      'GET /products?category=mugs&page=1',
    ])

    await page.goto('/category/mugs')
    await waitForHydration(page)
    await page.waitForTimeout(300)
    await expect(page.getByTestId('product')).toHaveCount(8)
    expect(await visitor.requests('browser')).toEqual([])
    expect(problems).toEqual([])
  })

  test('loads more pages, then keeps them after leaving and coming back', async ({
    page,
    visitor,
    problems,
  }) => {
    await page.goto('/category/mugs')
    await waitForHydration(page)
    const products = page.getByTestId('product')
    const loadMore = page.getByRole('button', { name: 'Load more' })
    await loadMore.click()
    await expect(products).toHaveCount(16)
    await loadMore.click()
    await expect(products).toHaveCount(24)
    await expect(loadMore).toHaveCount(0)
    const listRequests = async () =>
      (await visitor.requests('browser')).filter((r) =>
        r.startsWith('GET /products?'),
      )
    const pages = [
      'GET /products?category=mugs&page=2',
      'GET /products?category=mugs&page=3',
    ]
    expect(await listRequests()).toEqual(pages)

    const link = page.getByRole('link', { name: 'mugs no. 20', exact: true })
    await link.scrollIntoViewIfNeeded()
    const scrollY = await page.evaluate(() => window.scrollY)
    expect(scrollY).toBeGreaterThan(500)
    await link.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'mugs no. 20',
    )
    await page.goBack()
    await expect(products).toHaveCount(24)
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeCloseTo(scrollY, -1)
    expect(await listRequests()).toEqual(pages)
    expect(problems).toEqual([])
  })
})

test.describe('product', () => {
  test('streams reviews after the product', async ({ visitor }) => {
    await visitor.setRules({ path: '/products/mugs-1/reviews', delay: 1500 })
    const { chunks, html } = await visitor.readHtml(
      'http://localhost:4340/product/mugs-1',
    )
    const first = chunks[0]
    expect(first.text).toContain('<h1>mugs no. 1</h1>')
    expect(first.text).toContain('20 in stock')
    expect(first.text).toContain('Loading reviews')
    expect(first.text).not.toContain('Good value')
    expect(first.at).toBeLessThan(1000)
    const reviewsAt = chunks.find((c) =>
      c.text.includes('data-testid="review"'),
    )
    expect(reviewsAt!.at).toBeGreaterThanOrEqual(1400)
    expect(html).toContain('</html>')
    expect(await visitor.requests('server')).toEqual([
      'GET /cart',
      'GET /products/mugs-1',
      'GET /products/mugs-1/related',
      'GET /products/mugs-1/reviews',
    ])
  })

  test('the browser shows the product while the reviews load', async ({
    page,
    visitor,
    problems,
  }) => {
    await visitor.setRules({ path: '/products/mugs-1/reviews', delay: 1500 })
    await page.goto('/product/mugs-1', { waitUntil: 'commit' })
    await expect(page.getByText('Loading reviews')).toBeVisible({
      timeout: 1000,
    })
    await expect(page.getByTestId('price')).toBeVisible()
    await waitForHydration(page)
    await expect(page.getByTestId('review')).toHaveCount(0)
    await expect(page.getByTestId('review')).toHaveCount(2)
    expect(await dataRequests(visitor)).toEqual([])
    expect(problems).toEqual([])
  })

  for (const reviewsDelay of [0, 50, 1500]) {
    for (const scripts of ['early', 'after the whole response'] as const) {
      test(`browser repeats nothing: reviews ${reviewsDelay} ms, scripts ${scripts}`, async ({
        page,
        visitor,
        problems,
      }) => {
        await visitor.setRules(
          { path: '/products/mugs-2/reviews', delay: reviewsDelay },
          { path: '/products/mugs-2/related', delay: reviewsDelay / 2 },
        )
        if (scripts !== 'early') {
          await page.route('**/assets/*.js', async (route) => {
            await new Promise((r) => setTimeout(r, reviewsDelay + 700))
            await route.continue()
          })
        }
        await page.goto('/product/mugs-2', { waitUntil: 'commit' })
        await expect(page.getByTestId('price')).toBeVisible()
        await waitForHydration(page)
        await expect(page.getByTestId('review')).toHaveCount(2)
        await expect(page.getByTestId('related')).toHaveCount(3)
        await page.waitForTimeout(300)
        expect(await dataRequests(visitor)).toEqual([])
        expect(problems).toEqual([])
      })
    }
  }

  test('queries that start during render are not repeated, 25 loads', async ({
    page,
    visitor,
    problems,
  }) => {
    for (let i = 0; i < 25; i++) {
      await visitor.setRules({
        path: '/products/mugs-3/related',
        delay: [0, 5, 15, 40, 120][i % 5],
      })
      await page.goto('/product/mugs-3')
      await waitForHydration(page)
      await expect(page.getByTestId('related')).toHaveCount(3)
    }
    await page.waitForTimeout(300)
    expect(
      count(await visitor.requests('server'), 'GET /products/mugs-3/related'),
    ).toBe(25)
    expect(await dataRequests(visitor)).toEqual([])
    expect(problems).toEqual([])
  })

  test('hover preloads the product and its reviews', async ({
    page,
    visitor,
    problems,
  }) => {
    await page.goto('/category/mugs')
    await waitForHydration(page)
    const link = page.getByRole('link', { name: 'mugs no. 4', exact: true })
    await link.hover()
    const preloaded = ['GET /products/mugs-4', 'GET /products/mugs-4/reviews']
    await expect.poll(() => dataRequests(visitor)).toEqual(preloaded)
    await page.waitForTimeout(200)

    await visitor.setRules(
      { path: '/products/mugs-4', delay: 5000 },
      { path: '/products/mugs-4/reviews', delay: 5000 },
    )
    await link.click()
    await expect(page.getByTestId('review')).toHaveCount(2, { timeout: 2000 })
    await expect(page.getByTestId('related')).toHaveCount(3)
    expect(await dataRequests(visitor)).toEqual([
      preloaded[0],
      'GET /products/mugs-4/related',
      preloaded[1],
    ])
    expect(problems).toEqual([])
  })
})

test.describe('live stock', () => {
  test('updates a product that was loaded on the server', async ({
    page,
    visitor,
    problems,
  }) => {
    await page.clock.install()
    await page.goto('/product/mugs-5')
    await waitForHydration(page)
    await expect(page.getByTestId('stock')).toHaveText('20 in stock')
    await expect.poll(() => visitor.openStreams()).toBe(1)
    await setStock('mugs-5', 3)
    await expect(page.getByTestId('stock')).toHaveText('3 in stock')
    expect(await dataRequests(visitor)).toEqual([])
    const stream = 'GET /products/mugs-5/stock-stream'
    expect(count(await visitor.requests('browser'), stream)).toBe(1)
    expect(count(await visitor.requests('server'), stream)).toBe(0)

    await page.getByRole('link', { name: 'Shop', exact: true }).click()
    await expect(page.getByRole('link', { name: 'teas' })).toBeVisible()
    expect(await visitor.openStreams()).toBe(1)
    await page.clock.runFor(61_000)
    await expect.poll(() => visitor.openStreams()).toBe(0)
    expect(problems).toEqual([])
  })

  test('add to cart updates the header and the stock', async ({
    page,
    visitor,
    problems,
  }) => {
    await visitor.setRules({ method: 'POST', path: '/cart/items', delay: 800 })
    await page.goto('/product/mugs-6')
    await waitForHydration(page)
    await expect.poll(() => visitor.openStreams()).toBe(1)
    await page.getByRole('button', { name: 'Add to cart' }).click()
    await expect(page.getByTestId('cart')).toContainText('1 items', {
      timeout: 500,
    })
    await expect(page.getByTestId('stock')).toHaveText('20 in stock')
    await expect(page.getByTestId('stock')).toHaveText('19 in stock')
    await expect
      .poll(() => dataRequests(visitor))
      .toEqual(['GET /cart', 'POST /cart/items'])
    await expect(page.getByTestId('cart')).toContainText('1 items')
    expect(problems).toEqual([])
  })

  test('a rejected add to cart is undone', async ({ page, visitor }) => {
    await visitor.setRules({
      method: 'POST',
      path: '/cart/items',
      delay: 500,
      status: 500,
    })
    await page.goto('/product/mugs-6')
    await waitForHydration(page)
    await page.getByRole('button', { name: 'Add to cart' }).click()
    await expect(page.getByTestId('cart')).toContainText('1 items')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByTestId('cart')).toContainText('0 items')
  })
})

test.describe('failures', () => {
  test('missing product', async ({ page, visitor }) => {
    const { status, html } = await visitor.readHtml(
      'http://localhost:4340/product/mugs-99',
    )
    expect(status).toBe(404)
    expect(html).toContain('Product not found')
    await page.goto('/product/mugs-99')
    await waitForHydration(page)
    await page.waitForTimeout(300)
    await expect(page.getByText('Product not found')).toBeVisible()
    expect(await visitor.requests('browser')).toEqual([])
  })

  test('product request fails on the server, then is retried', async ({
    page,
    visitor,
  }) => {
    const rule = { path: '/products/mugs-7', status: 500, times: 1 }
    await visitor.setRules(rule)
    const { status, html } = await visitor.readHtml(
      'http://localhost:4340/product/mugs-7',
    )
    expect(status).toBe(500)
    expect(html).toContain('Could not load this product')
    expect(html).not.toContain('SECRET')

    await visitor.setRules(rule)
    await page.goto('/product/mugs-7')
    await waitForHydration(page)
    await page.waitForTimeout(300)
    expect(await visitor.requests('browser')).toEqual([])
    await page.getByRole('button', { name: 'Retry product' }).click()
    await expect(page.getByTestId('price')).toBeVisible()
    await expect(page.getByTestId('review')).toHaveCount(2)
    await expect(page.getByTestId('related')).toHaveCount(3)
    expect(await dataRequests(visitor)).toEqual([
      'GET /products/mugs-7',
      'GET /products/mugs-7/related',
    ])
  })

  for (const delay of [0, 800]) {
    test(`reviews fail after ${delay} ms, then are retried`, async ({
      page,
      visitor,
    }) => {
      const rule = { path: '/products/mugs-8/reviews', delay, status: 500 }
      await visitor.setRules(rule)
      const { status, html } = await visitor.readHtml(
        'http://localhost:4340/product/mugs-8',
      )
      expect(status).toBe(200)
      expect(html).toContain('RedactedError')
      expect(html).not.toContain('SECRET')

      await page.goto('/product/mugs-8')
      await waitForHydration(page)
      const retry = page.getByRole('button', { name: 'Retry reviews' })
      await expect(retry).toBeVisible()
      await expect(page.getByTestId('price')).toBeVisible()
      await page.waitForTimeout(300)
      expect(await dataRequests(visitor)).toEqual([])
      await visitor.setRules()
      await retry.click()
      await expect(page.getByTestId('review')).toHaveCount(2)
      expect(await dataRequests(visitor)).toEqual([
        'GET /products/mugs-8/reviews',
      ])
    })
  }
})

test('two visitors at once never see each other', async ({ visitor }) => {
  const { Visitor } = await import('./helpers.ts')
  const visitors = ['anna', 'boris'].map(
    (n) => new Visitor(`${visitor.name}-${n}`),
  )
  for (const v of visitors) {
    await v.setRules({ path: '/cart', delay: 30 })
  }
  await Promise.all(
    Array.from({ length: 20 }, async (_, i) => {
      const me = visitors[i % 2]
      const other = visitors[(i + 1) % 2]
      const { html } = await me.readHtml('http://localhost:4340/product/teas-1')
      expect(html).toContain(`${me.name}&#x27;s cart`)
      expect(html).not.toContain(other.name)
    }),
  )
  for (const v of visitors) {
    expect(count(await v.requests('server'), 'GET /cart')).toBe(10)
  }
})

test.describe('payloads that arrive later, from a server function', () => {
  for (const [button, expected] of [
    ['Refresh with defaults', 8],
    ['Refresh and keep the list', 24],
  ] as const) {
    test(`${button}: ${expected} products`, async ({
      page,
      visitor,
      problems,
    }) => {
      await page.goto('/later-payloads')
      await waitForHydration(page)
      const products = page.getByTestId('product')
      const loadMore = page.getByRole('button', { name: 'Load more' })
      await loadMore.click()
      await expect(products).toHaveCount(16)
      await loadMore.click()
      await expect(products).toHaveCount(24)
      await setStock('teas-1', 7)
      await page.getByRole('button', { name: button }).click()
      await expect
        .poll(async () =>
          count(
            await visitor.requests('server'),
            'GET /products?category=teas&page=1',
          ),
        )
        .toBe(2)
      await page.waitForTimeout(500)
      await expect(products).toHaveCount(expected)
      await expect(products.first()).toContainText(
        expected === 8 ? '7 in stock' : '20 in stock',
      )
      await setStock('teas-1', 20)
      expect(problems).toEqual([])
    })
  }

  for (const outcome of ['arrive', 'fail'] as const) {
    test(`pending reviews that ${outcome}`, async ({ page, visitor }) => {
      await visitor.setRules({
        path: '/products/teas-1/reviews',
        delay: 700,
        status: outcome === 'fail' ? 500 : undefined,
      })
      await page.goto('/later-payloads')
      await waitForHydration(page)
      await page
        .getByRole('button', { name: 'Reviews from a server function' })
        .click()
      await expect(page.getByText('Loading reviews')).toBeVisible()
      if (outcome === 'fail')
        await expect(page.getByRole('alert')).toBeVisible()
      else await expect(page.getByTestId('review')).toHaveCount(2)
      expect(await dataRequests(visitor)).toEqual([])
    })
  }
})

test.describe('with only the setup from the docs', () => {
  test.use({ baseURL: DOCS_SETUP })

  test('a query that starts during render is requested again', async ({
    page,
    visitor,
    problems,
  }) => {
    await page.goto('/product/kettles-1')
    await waitForHydration(page)
    await expect(page.getByTestId('review')).toHaveCount(2)
    await expect
      .poll(() => visitor.requests('browser'))
      .toEqual(['GET /products/kettles-1/related'])
    expect(problems).toEqual([])
  })

  test('live stock does not start for a hydrated product', async ({
    page,
    visitor,
  }) => {
    await page.goto('/product/kettles-2')
    await waitForHydration(page)
    await page.waitForTimeout(500)
    expect(await visitor.openStreams()).toBe(0)
    await setStock('kettles-2', 3)
    await page.waitForTimeout(500)
    await expect(page.getByTestId('stock')).toHaveText('20 in stock')
  })
})
