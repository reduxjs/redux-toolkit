import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const calls = (page: Page) => page.evaluate(() => window.calls)

async function openAndSwitch(page: Page, name: string, failures: number) {
  await page.goto(`/repro.html?case=${name}&fail=${failures}`)
  await expect(page.getByTestId('content')).toHaveText('data a')
  await page.getByRole('button', { name: 'Next' }).click()
}

test.describe('useStartQuery with its argument changed in a transition', () => {
  test('a failed request is sent once', async ({ page }) => {
    await openAndSwitch(page, 'startQueryTransition', 9)
    await expect(page.getByTestId('error')).toBeVisible()
    await page.waitForTimeout(1000)
    expect(await calls(page)).toEqual(['a', 'b'])
  })

  test('the error screen does not stay up over cached data', async ({
    page,
  }) => {
    await openAndSwitch(page, 'startQueryTransition', 1)
    await expect(page.getByTestId('error')).toBeVisible()
    await page.waitForTimeout(1000)
    const cached = await page.getByTestId('cache').textContent()
    const errorShown = await page.getByTestId('error').isVisible()
    expect({ cached, errorShown }).not.toEqual({
      cached: 'fulfilled',
      errorShown: true,
    })
  })
})

for (const name of ['startQueryDeferredRef', 'suspenseQueryTransition']) {
  test(`${name}: a failed request is sent once, and Retry recovers`, async ({
    page,
  }) => {
    await openAndSwitch(page, name, 1)
    await expect(page.getByTestId('error')).toBeVisible()
    await page.waitForTimeout(1000)
    expect(await calls(page)).toEqual(['a', 'b'])
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByTestId('content')).toHaveText('data b')
    expect(await calls(page)).toEqual(['a', 'b', 'b'])
  })
}

test('a transition around a Redux dispatch keeps the old content', async ({
  page,
}) => {
  await openAndSwitch(page, 'suspenseQueryReduxTransition', 0)
  await page.waitForTimeout(80)
  await expect(page.getByTestId('fallback')).toBeHidden({ timeout: 1 })
})

test('resetKeys on the urgent value resends the old failed request', async ({
  page,
}) => {
  await page.goto('/repro.html?case=urgentResetKey&fail=9')
  await expect(page.getByTestId('error')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByTestId('content')).toHaveText('data a')
  expect((await calls(page)).sort()).toEqual(['a', 'b', 'b'])
})
