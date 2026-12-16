import { configureStore } from '@reduxjs/toolkit'
import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'

/**
 * End-to-end checks of the two server rendering setups hydration is meant to
 * serve: React Server Components that pass unresolved promises to a client
 * component, and a router whose dehydrate/hydrate hooks carry extra state
 * through a promise-aware serializer.
 */

interface Status {
  online: boolean
}
interface Inbox {
  items: string[]
}

function createAppApi() {
  const queryFnCalls: string[] = []
  const api = createApi({
    baseQuery: fakeBaseQuery<string>(),
    endpoints: (build) => ({
      getStatus: build.query<Status, void>({
        queryFn: () => {
          queryFnCalls.push('getStatus')
          return { data: { online: true } }
        },
      }),
      getInbox: build.query<Inbox, { folder: string }>({
        queryFn: () => {
          queryFnCalls.push('getInbox')
          return { data: { items: ['client'] } }
        },
      }),
    }),
  })
  const makeStore = () =>
    configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (gdm) => gdm().concat(api.middleware),
    })
  return { api, makeStore, queryFnCalls }
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  !!value && typeof (value as { then?: unknown }).then === 'function'

/**
 * Stands in for a serializer that supports promises (Flight, seroval):
 * plain values are copied through JSON, promises arrive as new promises that
 * settle the same way.
 */
function transport<T>(value: T): T {
  if (isThenable(value)) {
    return Promise.resolve(value).then(transport) as T
  }
  if (Array.isArray(value)) return value.map(transport) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, transport(v)]),
    ) as T
  }
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

/** What React's `use()` does to a promise once it has read it. */
async function markAsRead(promise: PromiseLike<unknown>) {
  const value = await promise
  Object.assign(promise, { status: 'fulfilled', value })
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('React Server Components seeding', () => {
  // The server half: data functions, not a store, produce promises that
  // cross the RSC boundary unresolved.
  type App = ReturnType<typeof createAppApi>
  type Payload = Parameters<App['api']['util']['hydrate']>[0]

  function serverRender(deferred: {
    resolveInbox?: (inbox: Inbox | undefined) => void
  }) {
    const inbox = new Promise<Inbox | undefined>((resolve) => {
      deferred.resolveInbox = resolve
    })
    const payload: Payload = {
      version: 1,
      reducerPath: 'api',
      queries: [
        {
          endpointName: 'getStatus',
          originalArgs: undefined,
          status: 'pending',
          promise: Promise.resolve({ data: { online: false } }),
        },
        {
          endpointName: 'getInbox',
          originalArgs: { folder: 'all' },
          status: 'pending',
          // "Nothing to seed" has to be a rejection, which hydrate drops
          promise: inbox.then((value) => {
            if (value === undefined) throw new Error('nothing to seed')
            return { data: value }
          }),
        },
      ],
    }
    return transport(payload)
  }

  test('hydrating during each render writes pending entries once and settles them', async () => {
    const { api, makeStore, queryFnCalls } = createAppApi()
    const deferred: { resolveInbox?: (inbox: Inbox | undefined) => void } = {}
    const payload = serverRender(deferred)
    const client = makeStore()

    // The client component calls hydrate during render; Strict Mode and
    // later renders call it again with the same payload.
    const render = () => client.dispatch(api.util.hydrate(payload))
    render()
    const afterFirstRender = client.getState()
    render()
    expect(client.getState()).toBe(afterFirstRender)

    // Hooks rendered below find the running requests instead of fetching
    const status = client.dispatch(api.endpoints.getStatus.initiate())
    const inbox = client.dispatch(
      api.endpoints.getInbox.initiate({ folder: 'all' }),
    )
    expect(queryFnCalls).toEqual([])

    deferred.resolveInbox!({ items: ['server'] })
    await expect(status).resolves.toMatchObject({ data: { online: false } })
    await expect(inbox).resolves.toMatchObject({ data: { items: ['server'] } })
    expect(queryFnCalls).toEqual([])
    status.unsubscribe()
    inbox.unsubscribe()
  })

  test('promises already read with use() are written in the same render', async () => {
    const { api, makeStore } = createAppApi()
    const deferred: { resolveInbox?: (inbox: Inbox | undefined) => void } = {}
    const payload = serverRender(deferred)
    deferred.resolveInbox!({ items: ['server'] })
    await Promise.all(
      payload.queries.map(
        (q) => q.status === 'pending' && markAsRead(q.promise),
      ),
    )

    const client = makeStore()
    client.dispatch(api.util.hydrate(payload))
    expect(
      api.endpoints.getInbox.select({ folder: 'all' })(client.getState()),
    ).toMatchObject({
      isSuccess: true,
      data: { items: ['server'] },
    })
  })

  test('a seed with nothing to send leaves the client to fetch', async () => {
    const { api, makeStore, queryFnCalls } = createAppApi()
    const deferred: { resolveInbox?: (inbox: Inbox | undefined) => void } = {}
    const payload = serverRender(deferred)
    const client = makeStore()
    client.dispatch(api.util.hydrate(payload))

    deferred.resolveInbox!(undefined)
    await tick()
    await tick()
    expect(
      client.getState().api.queries['getInbox({"folder":"all"})'],
    ).toBeUndefined()

    await client.dispatch(
      api.endpoints.getInbox.initiate({ folder: 'all' }, { subscribe: false }),
    )
    expect(queryFnCalls).toEqual(['getInbox'])
  })
})

describe('router dehydrate and hydrate hooks', () => {
  // Mirrors a router that lets the app add its own state to the payload:
  // `dehydrate: () => ({ ...original(), rtkq })` on the server and
  // `hydrate: (payload) => dispatch(hydrate(payload.rtkq))` on the client.
  function createRouter(dehydrate: () => unknown) {
    return { options: { dehydrate } as { dehydrate: () => unknown } }
  }

  test('a server store dehydrated by the router fills the client store', async () => {
    const { api, makeStore, queryFnCalls } = createAppApi()

    // Server: one store per request, loaders start queries
    const server = makeStore()
    await server.dispatch(
      api.endpoints.getStatus.initiate(undefined, { subscribe: false }),
    )
    const inboxLoad = server.dispatch(
      api.endpoints.getInbox.initiate({ folder: 'all' }, { subscribe: false }),
    )
    const router = createRouter(() => ({ routerState: 'original' }))
    const original = router.options.dehydrate
    router.options.dehydrate = () => ({
      ...(original() as object),
      rtkq: server.dispatch(api.util.dehydrate({ includePending: true })),
    })
    const sent = transport(router.options.dehydrate()) as {
      routerState: string
      rtkq: DehydratedStateFromApi<typeof api>
    }
    // Tearing down the server store must wait for running requests, or their
    // entries are aborted and dropped on the client
    await inboxLoad
    server.dispatch(api.util.resetApiState())
    expect(queryFnCalls).toEqual(['getStatus', 'getInbox'])

    // Client
    const client = makeStore()
    client.dispatch(api.util.hydrate(sent.rtkq))
    expect(sent.routerState).toBe('original')
    expect(api.endpoints.getStatus.select()(client.getState()).data).toEqual({
      online: true,
    })
    await tick()
    await tick()
    expect(
      api.endpoints.getInbox.select({ folder: 'all' })(client.getState()).data,
    ).toEqual({ items: ['client'] })

    // Navigations hydrate again with partial payloads
    const later = makeStore()
    await later.dispatch(
      api.endpoints.getStatus.initiate(undefined, {
        subscribe: false,
        forceRefetch: true,
      }),
    )
    client.dispatch(
      api.util.hydrate(
        transport(
          later.dispatch(
            api.util.dehydrate({
              shouldDehydrateQuery: (entry) =>
                entry.endpointName === 'getStatus',
            }),
          ),
        ),
      ),
    )
    expect(Object.keys(client.getState().api.queries).sort()).toEqual([
      'getInbox({"folder":"all"})',
      'getStatus(undefined)',
    ])
    expect(queryFnCalls).toEqual(['getStatus', 'getInbox', 'getStatus'])
  })

  test('resetting the server store before pending requests finish drops them', async () => {
    const { api, makeStore } = createAppApi()
    const server = makeStore()
    server.dispatch(
      api.endpoints.getInbox.initiate({ folder: 'all' }, { subscribe: false }),
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sent = transport(
      server.dispatch(api.util.dehydrate({ includePending: true })),
    )
    server.dispatch(api.util.resetApiState())

    const client = makeStore()
    client.dispatch(api.util.hydrate(sent))
    await tick()
    await tick()
    expect(client.getState().api.queries).toEqual({})
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0][0]).toContain(
      '"getInbox({"folder":"all"})" was cleared by `resetApiState` after `dehydrate`',
    )
    warn.mockRestore()
  })
})
