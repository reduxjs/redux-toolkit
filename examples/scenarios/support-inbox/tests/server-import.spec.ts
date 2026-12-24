import { countRequests, expect, reset, signInAs, test } from './helpers'

for (const entry of ['react', 'core']) {
  test(`Server Component fetches and dehydrates with the ${entry} entry point @dev`, async ({
    page,
    context,
    problems,
  }) => {
    await signInAs(context, 'alice')
    await reset()
    await page.goto(`/lab/server-import/${entry}`)
    const payload = JSON.parse(
      (await page.getByTestId('payload').textContent()) ?? '',
    )
    expect(payload.queries).toEqual([
      expect.objectContaining({
        endpointName: 'getProbe',
        status: 'fulfilled',
        data: { key: 'server-import' },
      }),
    ])
    const requests = await countRequests()
    const source = entry === 'react' ? 'ssr' : 'rsc'
    expect(requests[`${source} GET /probe/server-import`]).toBe(1)
    expect(
      Object.keys(requests).filter((key) => key.startsWith('browser')),
    ).toEqual([])
    expect(problems).toEqual([])
  })
}
