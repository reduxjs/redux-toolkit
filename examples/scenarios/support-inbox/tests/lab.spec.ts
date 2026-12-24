import {
  countRequests,
  expect,
  holdScripts,
  recordText,
  reset,
  signInAs,
  test,
} from './helpers'

const hooks = ['query', 'query-below-suspense', 'start', 'suspense'] as const

let nextKey = 0

for (const hook of hooks) {
  for (const timing of ['after', 'before'] as const) {
    for (const outcome of ['succeeds', 'fails'] as const) {
      test(`${hook}: pending entry ${outcome} ${timing} hydration @dev`, async ({
        page,
        context,
        problems,
      }) => {
        const key = `p${nextKey++}`
        await signInAs(context, 'alice')
        const delay = timing === 'after' ? 2500 : 100
        await reset([
          {
            path: `/probe/${key}`,
            delay,
            fail: outcome === 'fails' ? 'server' : undefined,
          },
        ])
        const seen = await recordText(page, '[data-testid=probe]')
        const release =
          timing === 'before' ? await holdScripts(page) : undefined
        await page.goto(`/lab/${hook}?key=${key}&state=pending`, {
          waitUntil: 'commit',
        })
        if (release) {
          await page.waitForTimeout(1500)
          release()
        } else {
          await page.waitForSelector('html[data-hydrated]')
          await expect(page.getByTestId('probe')).toHaveText('Loading')
        }
        const isUseQueryBefore = hook.startsWith('query') && timing === 'before'
        if (isUseQueryBefore && outcome === 'fails') {
          // EXPECTED.md: not documented, so this only records what happens
          await page.waitForSelector('html[data-hydrated]')
          const requests = await countRequests(undefined, 1500)
          console.log(
            JSON.stringify({
              hook,
              timing,
              outcome,
              requests,
              seen: await seen.read(),
              problems,
            }),
          )
          expect(
            Object.keys(requests).filter((name) => name.startsWith('ssr')),
          ).toEqual([])
          return
        }
        await expect(page.getByTestId('probe')).toHaveText(
          outcome === 'fails' ? 'Error, retry' : `Data ${key}`,
        )
        const requests = await countRequests()
        console.log(
          JSON.stringify({
            hook,
            timing,
            outcome,
            requests,
            seen: await seen.read(),
            problems,
          }),
        )
        expect.soft(requests).toEqual({
          [`rsc GET /probe/${key}`]: 1,
          'rsc GET /me': 1,
          'rsc GET /inbox': 1,
        })
        // EXPECTED.md: the docs warn about a mismatch here. It depends on timing, so it may be absent.
        const isDocumentedMismatch = (text: string) =>
          isUseQueryBefore && /#418|hydrat/i.test(text)
        const unexpected = problems.filter(
          (text) => !/Probe failed/.test(text) && !isDocumentedMismatch(text),
        )
        expect.soft(unexpected).toEqual([])
        if (outcome === 'fails') {
          await page.getByRole('button', { name: 'Error, retry' }).click()
          await expect(page.getByTestId('probe')).toHaveText(`Data ${key}`)
          expect(await countRequests('browser')).toEqual({
            [`browser GET /probe/${key}`]: 1,
          })
        }
      })
    }
  }

  test(`${hook}: entry that already succeeded @dev`, async ({
    page,
    context,
    problems,
  }) => {
    const key = `p${nextKey++}`
    await signInAs(context, 'alice')
    await reset()
    const seen = await recordText(page, '[data-testid=probe]')
    await page.goto(`/lab/${hook}?key=${key}&state=settled`)
    await expect(page.getByTestId('probe')).toHaveText(`Data ${key}`)
    const requests = await countRequests()
    console.log(
      JSON.stringify({ hook, requests, seen: await seen.read(), problems }),
    )
    expect.soft(requests).toEqual({
      [`rsc GET /probe/${key}`]: 1,
      'rsc GET /me': 1,
      'rsc GET /inbox': 1,
    })
    expect(await seen.read()).toEqual([`Data ${key}`])
    expect(problems).toEqual([])
  })

  test(`${hook}: entry that already failed @dev`, async ({
    page,
    context,
    problems,
  }) => {
    const key = `p${nextKey++}`
    await signInAs(context, 'alice')
    await reset([{ path: `/probe/${key}`, delay: 300, fail: 'server' }])
    const seen = await recordText(page, '[data-testid=probe]')
    await page.goto(`/lab/${hook}?key=${key}&state=settled`)
    await page.waitForSelector('html[data-hydrated]')
    const requests = await countRequests(undefined, 1500)
    console.log(
      JSON.stringify({ hook, requests, seen: await seen.read(), problems }),
    )
    expect.soft(requests[`ssr GET /probe/${key}`] ?? 0).toBe(0)
    if (hook === 'suspense') {
      await expect(page.getByTestId('probe')).toHaveText('Error, retry')
      expect(requests[`browser GET /probe/${key}`] ?? 0).toBe(0)
    } else {
      await expect(page.getByTestId('probe')).toHaveText(`Data ${key}`)
      expect(requests[`browser GET /probe/${key}`]).toBe(1)
    }
  })
}
