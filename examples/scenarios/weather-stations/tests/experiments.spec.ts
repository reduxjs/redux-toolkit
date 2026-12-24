import { api, expect, settle, test } from './helpers'

test('infinite query with an undefined first page param, sent through JSON', async ({
  page,
}) => {
  await page.goto('/experiments/log')
  await expect(page.getByText('Log page 1')).toBeVisible()
  await settle(page)
  expect(await api.requests('server')).toEqual(['GET /log'])
  await page.getByRole('button', { name: 'Refetch' }).click()
  await expect.poll(async () => (await api.requests('browser')).length).toBe(2)
  await settle(page)
  // The refetch must ask for the same first page as the server did
  expect(await api.requests('browser')).toEqual(['GET /log', 'GET /me'])
})

test('the documented getServerSideProps code in getStaticProps stores a failed page', async ({
  request,
}) => {
  await api.rules({ 'GET /stations/alder-point': { status: 503 } })
  const rebuild = await request.get(
    '/api/revalidate?path=/experiments/docs-static',
  )
  expect(await rebuild.json()).toEqual({ revalidated: true })
  await api.reset()
  const html = await (await request.get('/experiments/docs-static')).text()
  expect(html).toContain('Station unavailable')
  await request.get('/api/revalidate?path=/experiments/docs-static')
})

test('production getServerSideProps does not check for undefined', async ({
  request,
}) => {
  for (const name of ['no-argument', 'optional-filter', 'undefined-field']) {
    const response = await request.get(`/experiments/raw/${name}`)
    expect(response.status(), name).toBe(200)
  }
})

test('these tests notice a hydration mismatch', async ({ page, problems }) => {
  await page.goto('/experiments/mismatch')
  await expect(page.getByText('browser', { exact: true })).toBeVisible()
  expect(problems.join('\n')).toMatch(/Minified React error #418|[Hh]ydration/)
  problems.length = 0
})
