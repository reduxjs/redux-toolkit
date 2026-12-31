/**
 * Small checks of RTK Query alone, without TanStack or a browser.
 */
import { setImmediate } from 'node:timers/promises'
import { expect, test } from '@playwright/test'
import { configureStore } from '@reduxjs/toolkit'
import { createApi, dehydrate, hydrate } from '@reduxjs/toolkit/query'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function setup({ delay = 0, fail = false, tick = false } = {}) {
  const events: string[] = []
  const api = createApi({
    baseQuery: async () => {
      events.push('request')
      if (delay) await wait(delay)
      return fail ? { error: 'bad' } : { data: 'fresh' }
    },
    endpoints: (build) => ({
      get: build.query<string, string>({
        query: (arg) => arg,
        keepUnusedDataFor: 0.1,
        async onCacheEntryAdded(_, { cacheDataLoaded, cacheEntryRemoved }) {
          events.push('added')
          void cacheEntryRemoved.then(() => events.push('removed'))
          await cacheDataLoaded.then(
            () => events.push('loaded'),
            () => {},
          )
        },
      }),
    }),
  })
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (gdm) => gdm().concat(api.middleware),
    enhancers: (gde) => gde(tick ? { autoBatch: { type: 'tick' } } : {}),
  })
  const start = () => store.dispatch(api.endpoints.get.initiate('a'))
  const status = () => api.endpoints.get.select('a')(store.getState()).status
  return { api, store, events, start, status }
}

test('a request in a server loader runs onCacheEntryAdded on the server', async () => {
  const server = setup()
  await server.start()
  expect(server.events).toContain('added')
})

for (const kind of ['fulfilled', 'pending', 'pending, then fails'] as const) {
  for (const runLifecycles of [undefined, true]) {
    test(`${kind} entry, runLifecycles: ${runLifecycles}`, async () => {
      const server = setup({
        delay: kind === 'fulfilled' ? 0 : 50,
        fail: kind === 'pending, then fails',
      })
      const request = server.start()
      if (kind === 'fulfilled') await request
      const client = setup()
      client.store.dispatch(
        hydrate(
          client.api,
          server.store.dispatch(
            dehydrate(server.api, { includePending: true }),
          ),
          { runLifecycles, retainFor: 0 },
        ),
      )
      const subscription = client.start()
      await wait(100)

      const failed = kind === 'pending, then fails'
      expect(client.status()).toBe(failed ? 'rejected' : 'fulfilled')
      const loaded = failed ? ['added'] : ['added', 'loaded']
      expect(client.events).toEqual(runLifecycles ? loaded : [])

      // A refetch does not start the lifecycle of an entry that was hydrated without it
      await subscription.refetch()
      await wait(20)
      expect(client.events.includes('added')).toBe(!!runLifecycles)

      subscription.unsubscribe()
      await wait(300)
      expect(client.events.includes('removed')).toBe(!!runLifecycles)
    })
  }
}

for (const tick of [true, false]) {
  test(`server store subscribers hear about a result at once, ${tick ? 'tick' : 'default'} batching`, async () => {
    // Expected to fail with the default: without requestAnimationFrame it waits for a 10 ms timer
    test.fail(!tick)
    const server = setup({ tick })
    const seen: string[] = []
    server.store.subscribe(() => seen.push(server.status()))
    await server.start()
    await setImmediate()
    expect(server.status()).toBe('fulfilled')
    expect(seen).toContain('fulfilled')
  })
}
