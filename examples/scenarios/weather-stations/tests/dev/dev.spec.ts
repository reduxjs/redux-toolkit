import { api, expect, signInAs, test } from '../helpers'

const rejectedAt: Record<string, string | null> = {
  'with-argument': null,
  failed: null,
  thrown: null,
  'null-data': null,
  'no-argument': '.payload.queries[0].originalArgs',
  'failed-no-argument': '.payload.queries[0].originalArgs',
  'infinite-undefined-param': '.payload.queries[0].originalArgs',
  'optional-filter': '.payload.queries[0].originalArgs.region',
  'undefined-field': '.payload.queries[0].data.region',
  'date-data': '.payload.queries[0].data.at',
}

for (const [name, path] of Object.entries(rejectedAt)) {
  test(`raw payload: Next ${path ? 'rejects' : 'accepts'} ${name}`, async ({
    request,
  }) => {
    const response = await request.get(`/experiments/raw/${name}`)
    expect(response.status()).toBe(path ? 500 : 200)
    if (path) {
      expect(await response.text()).toContain(
        `Error serializing \`${path}\` returned from`,
      )
    }
  })
}

test('leaving out an undefined originalArgs is enough for a query with no argument', async ({
  request,
}) => {
  const status = async (name: string) =>
    (await request.get(`/experiments/raw/${name}?omit`)).status()
  expect(await status('no-argument')).toBe(200)
  expect(await status('failed-no-argument')).toBe(200)
  expect(await status('optional-filter')).toBe(500)
})

test('no React warnings while navigating with hydration in _app', async ({
  page,
  context,
}) => {
  await signInAs(context, 'alice')
  await page.goto('/')
  await page.getByRole('button', { name: 'Save Bear Lake' }).click()
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(3)
  // The list is still mounted when the next page's payload is hydrated
  await page.getByRole('link', { name: 'Saved' }).click()
  await expect(page.getByText('alice-new-note')).toBeVisible()
  await page.goBack()
  await expect(
    page.getByRole('heading', { name: 'Weather stations' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Alder Point' }).click()
  await expect(page.getByTestId('notice')).toBeVisible()
  await page.getByRole('link', { name: 'Live readings' }).click()
  await expect(page.getByTestId('reading')).toContainText('(reading 2)')
  await page.goBack()
  await expect(page.getByTestId('notice')).toBeVisible()
})

test('dev: failed reading on the server', async ({ page }) => {
  await api.rules({ 'GET /readings/frost-ridge': { status: 503, times: 1 } })
  await page.goto('/stations/frost-ridge/live')
  await expect(page.getByTestId('reading')).toContainText('°C')
})
