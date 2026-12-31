import { expect, test } from './helpers.ts'

test('React Router default: a deferred ref does not make the URL state urgent', async ({
  page,
  app,
}) => {
  await app.control({ rules: [{ match: 'b-1002$', delay: 1500 }] })
  await page.goto('/repro.html?case=routerDeferredRef')
  await expect(page.getByRole('heading')).toHaveText('b-1001')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page).toHaveURL(/b-1002/)
  await page.waitForTimeout(300)
  await expect(page.getByRole('status')).toHaveText('b-1001')
  await expect(page.getByRole('status')).toHaveText('b-1002')
})

test('React Router default: useQuery shows the new URL state at once', async ({
  page,
  app,
}) => {
  await app.control({ rules: [{ match: 'b-1002$', delay: 1500 }] })
  await page.goto('/repro.html?case=routerUseQuery')
  await expect(page.getByRole('heading')).toHaveText('b-1001')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('status')).toHaveText('b-1002', {
    timeout: 1000,
  })
  await expect(page.getByRole('heading')).toHaveText('b-1001')
})

test('ErrorBoundary without a key or resetKeys keeps the error after the id changes', async ({
  page,
  app,
}) => {
  await page.goto('/repro.html?case=docsErrorBoundary')
  await expect(page.getByRole('heading')).toHaveText('b-1001')
  await app.control({ rules: [{ match: 'b-1002$', status: 500 }] })
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  const requests = await app.requestsDuring(async () => {
    await page.getByRole('button', { name: 'Other' }).click()
  }, 1500)
  expect(requests.map((r) => r.url)).toEqual(['/api/builds/b-1004'])
  await expect(page.getByRole('alert')).toBeVisible()
})

const cases = ['transition', 'router', 'suspenseQuery', 'deferredRef']

for (const name of cases) {
  for (const delay of [5, 150, 600]) {
    test(`${name}: a request that fails after ${delay} ms is sent once`, async ({
      page,
      app,
    }) => {
      await page.goto(`/repro.html?case=${name}`)
      await expect(page.getByRole('heading')).toHaveText('b-1001')
      await app.control({ rules: [{ match: 'b-1002$', status: 500, delay }] })
      const requests = await app.requestsDuring(async () => {
        await page.getByRole('button', { name: 'Next' }).click()
      }, 3000)
      const outcome = (await page.getByRole('alert').isVisible())
        ? 'error shown'
        : 'old content'
      expect({ sent: requests.length, outcome }).toEqual({
        sent: 1,
        outcome: 'error shown',
      })
    })
  }
}
