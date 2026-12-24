import { expect, test } from './harness.ts'

// The dev server runs with StrictMode on. The counts are the production ones.

test('list, environment change and toggle', async ({ app }) => {
  await app.open()
  await expect(app.table()).toBeVisible()
  await app.settle()
  expect(await app.requestLines()).toEqual(['GET production/flags'])

  await app.mark()
  await app.chooseEnvironment('staging')
  await app.settle(1200)
  expect(await app.requestLines()).toEqual(['GET staging/flags'])
  expect(await app.everVisible('list-skeleton')).toBe(false)

  await app.mark()
  await app.toggle('Dark mode').click()
  await app.settle(1200)
  expect(await app.requestLines()).toEqual([
    'PATCH staging/flags/dark-mode',
    'GET staging/flags',
  ])
  expect(app.consoleErrors).toEqual([])
})

test('open a flag', async ({ app }) => {
  await app.open('#/flags/checkout-v2')
  await expect(app.page.getByTestId('rules')).toBeVisible()
  await expect(app.page.getByTestId('usage')).toBeVisible()
  await app.settle()
  expect((await app.requestLines()).sort()).toEqual([
    'GET production/flags',
    'GET production/flags/checkout-v2',
    'GET production/flags/checkout-v2/usage',
    'GET production/rulesets/rs-production-checkout-v2',
    'GET production/segments',
  ])
  expect(app.consoleErrors).toEqual([])
})

for (const [name, match] of [
  ['usage', 'checkout-v2/usage$'],
  ['detail', 'flags/checkout-v2$'],
] as const) {
  test(`failure and retry: ${name}`, async ({ app }) => {
    await app.configure({ failures: [{ match, times: 1 }] })
    await app.open('#/flags/checkout-v2')
    await expect(app.page.getByTestId(`${name}-error`)).toBeVisible()
    await app.settle(1200)
    expect(await app.requests(match)).toHaveLength(1)
    await app.mark()
    await app.retry().click()
    await expect(app.page.getByTestId(`${name}-error`)).toBeHidden()
    await app.settle(1200)
    expect(await app.requests(match)).toHaveLength(1)
    await expect(app.page.getByTestId('usage')).toBeVisible()
  })
}
