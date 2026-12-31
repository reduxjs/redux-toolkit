import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { Middleware, UnknownAction } from '@reduxjs/toolkit'
import { configureStore, SHOULD_AUTOBATCH } from '@reduxjs/toolkit'
import type {
  DehydratedState,
  DehydratedStateFromApi,
  HydrateOptions,
} from '@reduxjs/toolkit/query'
import type { MockInstance } from 'vitest'
import {
  createApi,
  dehydrate,
  fakeBaseQuery,
  hydrate,
  QueryStatus,
} from '@reduxjs/toolkit/query'

interface Post {
  id: number
  title: string
  validated?: boolean
}

type Result = { data: Post } | { error: string }

function postSchema(mode: 'sync' | 'async' = 'sync'): StandardSchemaV1<Post> {
  return {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate(value) {
        const post = value as Post
        const result: StandardSchemaV1.Result<Post> =
          post && typeof post.title === 'string'
            ? { value: { ...post, validated: true } }
            : { issues: [{ message: 'title must be a string' }] }
        return mode === 'async' ? Promise.resolve(result) : result
      },
    },
  }
}

function setup({
  keepUnusedDataFor = 60,
  catchSchemaFailure,
}: {
  keepUnusedDataFor?: number
  catchSchemaFailure?: () => string
} = {}) {
  const deferred: Record<string, ((result: Result) => void)[]> = {}
  const calls: string[] = []
  const started: string[] = []
  const added: { key: string; startReason: string }[] = []
  const dataLoaded: Post[] = []
  const onSchemaFailure = vi.fn()

  const request = (name: string, id: number) =>
    new Promise<Result>((resolve) => {
      calls.push(`${name}(${id})`)
      ;(deferred[`${name}(${id})`] ??= []).push(resolve)
    })

  const api = createApi({
    baseQuery: fakeBaseQuery<string>(),
    tagTypes: ['Post'],
    keepUnusedDataFor,
    onSchemaFailure,
    catchSchemaFailure,
    endpoints: (build) => ({
      getPost: build.query<Post, number>({
        queryFn: (id) => request('getPost', id),
        providesTags: (_result, _error, id) => [{ type: 'Post', id }],
        onQueryStarted(id) {
          started.push(`getPost(${id})`)
        },
        async onCacheEntryAdded(id, { startReason, cacheDataLoaded }) {
          added.push({ key: `getPost(${id})`, startReason })
          try {
            const { data } = await cacheDataLoaded
            dataLoaded.push(data)
          } catch {}
        },
      }),
      getValidated: build.query<Post, number>({
        queryFn: (id) => request('getValidated', id),
        responseSchema: postSchema(),
      }),
      getAsyncValidated: build.query<Post, number>({
        queryFn: (id) => request('getAsyncValidated', id),
        responseSchema: postSchema('async'),
      }),
      getUnchecked: build.query<Post, number>({
        queryFn: (id) => request('getUnchecked', id),
        responseSchema: postSchema(),
        skipSchemaValidation: true,
      }),
      addPost: build.mutation<Post, Post>({
        queryFn: (post) => ({ data: post }),
      }),
    }),
  })

  const makeStore = () =>
    configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (gdm) => gdm().concat(api.middleware),
    })

  const resolve = (key: string, result: Result) => {
    const resolvers = deferred[key]
    if (!resolvers?.length) throw new Error(`no request for ${key}`)
    resolvers.shift()!(result)
  }

  return {
    api,
    makeStore,
    resolve,
    calls,
    started,
    added,
    dataLoaded,
    onSchemaFailure,
  }
}

type Env = ReturnType<typeof setup>
type Store = ReturnType<Env['makeStore']>
type Payload = DehydratedStateFromApi<Env['api']>

const post = (id: number, title = `post ${id}`): Post => ({ id, title })

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

async function fetchOnServer(
  env: Env,
  store: Store,
  id: number,
  result: Result,
) {
  const promise = store.dispatch(
    env.api.endpoints.getPost.initiate(id, { subscribe: false }),
  )
  env.resolve(`getPost(${id})`, result)
  await promise
}

const roundTrip = <T>(payload: T): T => JSON.parse(JSON.stringify(payload))

const entryOf = (store: Store, id: number) =>
  store.getState().api.queries[`getPost(${id})`]

const providedPostIds = (store: Store) =>
  Object.entries(store.getState().api.provided.tags.Post ?? {})
    .filter(([, keys]) => keys.length > 0)
    .map(([id]) => id)

describe('dehydrate and hydrate', () => {
  test('throw for an object that createApi did not create', () => {
    const notAnApi = {} as ReturnType<typeof setup>['api']
    const message = 'this function needs an api from `createApi`'
    expect(() => dehydrate(notAnApi)).toThrow(message)
    expect(() =>
      hydrate(notAnApi, { version: 1, reducerPath: 'api', queries: [] }),
    ).toThrow(message)
  })

  let warn: MockInstance<typeof console.warn>
  let error: MockInstance<typeof console.error>

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    error = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    warn.mockRestore()
    error.mockRestore()
  })

  describe('settled entries', () => {
    test('moves fulfilled data to another store with its timestamps and tags', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { data: post(1) })
      const serverEntry = entryOf(server, 1)!

      const payload = roundTrip(server.dispatch(dehydrate(env.api)))
      expect(payload).toEqual({
        version: 1,
        reducerPath: 'api',
        queries: [
          {
            endpointName: 'getPost',
            originalArgs: 1,
            status: 'fulfilled',
            data: post(1),
            startedTimeStamp: serverEntry.startedTimeStamp,
            fulfilledTimeStamp: serverEntry.fulfilledTimeStamp,
          },
        ],
      })

      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))

      expect(
        env.api.endpoints.getPost.select(1)(client.getState()),
      ).toMatchObject({
        status: QueryStatus.fulfilled,
        isSuccess: true,
        data: post(1),
        startedTimeStamp: serverEntry.startedTimeStamp,
        fulfilledTimeStamp: serverEntry.fulfilledTimeStamp,
      })
      expect(providedPostIds(client)).toEqual(['1'])

      // A component mounting on the client uses the hydrated data
      const sub = client.dispatch(env.api.endpoints.getPost.initiate(1))
      expect(env.calls).toEqual(['getPost(1)'])
      sub.unsubscribe()
    })

    test('writes every settled entry in one auto-batched action', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { data: post(1) })
      await fetchOnServer(env, server, 2, { error: 'nope' })
      const payload = server.dispatch(dehydrate(env.api))

      const actions: UnknownAction[] = []
      const record: Middleware = () => (next) => (action) => {
        if (typeof action !== 'function') actions.push(action as UnknownAction)
        return next(action)
      }
      const client = configureStore({
        reducer: { api: env.api.reducer },
        middleware: (gdm) => gdm().prepend(record).concat(env.api.middleware),
      })
      client.dispatch(hydrate(env.api, payload))

      expect(actions).toHaveLength(1)
      expect(actions[0].meta).toMatchObject({ [SHOULD_AUTOBATCH]: true })

      expect(entryOf(client, 1)?.status).toBe('fulfilled')
      expect(entryOf(client, 2)?.status).toBe('rejected')
    })

    test('redacts errors by default and keeps the rejected status', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, {
        error: 'database password is hunter2',
      })

      const payload = roundTrip(server.dispatch(dehydrate(env.api)))
      expect(payload.queries[0]).toMatchObject({
        status: 'rejected',
        error: {
          name: 'RedactedError',
          message: 'Error redacted during dehydrate',
        },
      })
      expect(JSON.stringify(payload)).not.toContain('hunter2')

      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))
      expect(
        env.api.endpoints.getPost.select(1)(client.getState()),
      ).toMatchObject({
        status: QueryStatus.rejected,
        isError: true,
        error: { name: 'RedactedError' },
      })
    })

    test('logs the original error on the server in development', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { error: 'secret' })
      error.mockClear()

      vi.stubGlobal('window', undefined)
      server.dispatch(dehydrate(env.api))
      vi.unstubAllGlobals()

      expect(error).toHaveBeenCalledOnce()
      expect(error.mock.calls[0][0]).toContain('getPost(1)')
      expect(error.mock.calls[0][1]).toBe('secret')
    })

    test('uses a custom redactError', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { error: 'not found' })
      const redactError = vi.fn((err: unknown) => ({
        message: `client sees ${err}`,
      }))

      const payload = server.dispatch(dehydrate(env.api, { redactError }))

      expect(redactError).toHaveBeenCalledWith('not found', {
        queryCacheKey: 'getPost(1)',
        endpointName: 'getPost',
        originalArgs: 1,
        status: 'rejected',
      })
      expect(payload.queries[0]).toMatchObject({
        status: 'rejected',
        error: { message: 'client sees not found' },
      })
    })

    test('keeps the earlier data of a rejected entry', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { data: post(1) })
      const refetch = server.dispatch(
        env.api.endpoints.getPost.initiate(1, {
          subscribe: false,
          forceRefetch: true,
        }),
      )
      env.resolve('getPost(1)', { error: 'later failure' })
      await refetch

      const payload = server.dispatch(dehydrate(env.api))
      expect(payload.queries[0]).toMatchObject({
        status: 'rejected',
        data: post(1),
      })

      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))
      expect(entryOf(client, 1)).toMatchObject({
        status: 'rejected',
        data: post(1),
        error: { name: 'RedactedError' },
      })
    })

    test('accepts a hand-written payload', () => {
      const env = setup()
      const client = env.makeStore()
      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 3,
              status: 'fulfilled',
              data: post(3),
            },
          ],
        }),
      )
      expect(entryOf(client, 3)).toMatchObject({
        status: 'fulfilled',
        data: post(3),
      })
      expect(entryOf(client, 3)?.fulfilledTimeStamp).toEqual(expect.any(Number))
    })
  })

  describe('pending entries', () => {
    async function startOnServer(env: Env, id = 1) {
      const server = env.makeStore()
      const request = server.dispatch(
        env.api.endpoints.getPost.initiate(id, { subscribe: false }),
      )
      const payload = server.dispatch(
        dehydrate(env.api, { includePending: true }),
      )
      return { server, request, payload }
    }

    test('are left out unless includePending is set', async () => {
      const env = setup()
      const server = env.makeStore()
      server.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )
      expect(server.dispatch(dehydrate(env.api)).queries).toEqual([])
    })

    test('hydrate as pending and settle when the server request resolves', async () => {
      const env = setup()
      const { payload } = await startOnServer(env)
      expect(payload.queries[0]).toMatchObject({
        status: 'pending',
        promise: expect.any(Promise),
      })

      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))
      expect(entryOf(client, 1)?.status).toBe('pending')

      const running = client.dispatch(
        env.api.util.getRunningQueryThunk('getPost', 1),
      )
      expect(running).toBeDefined()
      expect(
        client.dispatch(env.api.endpoints.getPost.getRunningQuery(1)),
      ).toBe(running)

      // A client subscription joins the hydrated request instead of fetching
      const sub = client.dispatch(env.api.endpoints.getPost.initiate(1))
      expect(env.calls).toEqual(['getPost(1)'])

      env.resolve('getPost(1)', { data: post(1) })
      await expect(running).resolves.toMatchObject({
        data: post(1),
        isSuccess: true,
      })
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        data: post(1),
      })
      expect(providedPostIds(client)).toEqual(['1'])
      sub.unsubscribe()
    })

    test('become rejected with a redacted error when the server request fails', async () => {
      const env = setup()
      const { payload } = await startOnServer(env)
      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))

      env.resolve('getPost(1)', { error: 'internal detail' })
      await expect(
        payload.queries[0].status === 'pending' && payload.queries[0].promise,
      ).resolves.toEqual({
        error: {
          name: 'RedactedError',
          message: 'Error redacted during dehydrate',
        },
      })
      await tick()

      expect(entryOf(client, 1)).toMatchObject({
        status: 'rejected',
        error: { name: 'RedactedError' },
      })
    })

    test('are dropped when the server request is aborted', async () => {
      const env = setup()
      const { server, payload } = await startOnServer(env)
      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))
      expect(entryOf(client, 1)?.status).toBe('pending')

      server.dispatch(env.api.util.resetApiState())
      await tick()
      await tick()

      expect(entryOf(client, 1)).toBeUndefined()
      expect(error).not.toHaveBeenCalled()
    })

    test('reject an unread promise without an unhandled rejection', async () => {
      const env = setup()
      const { server, payload } = await startOnServer(env)
      server.dispatch(env.api.util.resetApiState())
      await tick()
      await tick()

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          '"getPost(1)" was cleared by `resetApiState` after `dehydrate`',
        ),
      )
      const [entry] = payload.queries
      if (entry.status !== 'pending') throw new Error('expected pending')
      await expect(entry.promise).rejects.toThrow('aborted before it settled')
    })

    test('drop a hand-written entry whose promise rejects', async () => {
      const env = setup()
      const client = env.makeStore()
      let rejectStream!: (reason: unknown) => void
      const stream = new Promise<never>((_, reject) => {
        rejectStream = reject
      })
      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'pending',
              promise: stream,
            },
          ],
        }),
      )
      expect(entryOf(client, 1)?.status).toBe('pending')

      rejectStream(new Error('stream closed'))
      await tick()
      await tick()
      expect(entryOf(client, 1)).toBeUndefined()
    })

    test('read an already-fulfilled thenable without waiting', () => {
      const env = setup()
      const value = { data: post(1) }
      const thenable = Object.assign(Promise.resolve(value), {
        status: 'fulfilled',
        value,
      })
      const client = env.makeStore()
      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'pending',
              promise: thenable,
            },
          ],
        }),
      )
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        data: post(1),
      })
    })

    test('read an already-settled error result without waiting', () => {
      const env = setup()
      const value = { error: 'gone' }
      const thenable = Object.assign(Promise.resolve(value), {
        status: 'fulfilled',
        value,
      })
      const client = env.makeStore()
      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'pending',
              promise: thenable,
            },
          ],
        }),
      )
      expect(entryOf(client, 1)).toMatchObject({
        status: 'rejected',
        error: 'gone',
      })
    })

    test('take over an existing entry and keep its data while pending', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(1000)
      const env = setup()
      const client = env.makeStore()
      client.dispatch(
        env.api.util.upsertQueryData('getPost', 1, post(1, 'old')),
      )
      await tick()

      // The server request has to start after the client's data was written
      vi.setSystemTime(2000)
      const { payload } = await startOnServer(env)
      client.dispatch(hydrate(env.api, payload))
      vi.useRealTimers()
      expect(entryOf(client, 1)).toMatchObject({
        status: 'pending',
        data: post(1, 'old'),
      })

      env.resolve('getPost(1)', { error: 'failed' })
      await tick()
      await tick()
      expect(entryOf(client, 1)).toMatchObject({
        status: 'rejected',
        data: post(1, 'old'),
        error: { name: 'RedactedError' },
      })
    })
  })

  describe('which entries are written', () => {
    test('skips entries older than the cached data and is idempotent', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { data: post(1) })
      const payload = server.dispatch(dehydrate(env.api))
      const fulfilledTimeStamp = entryOf(server, 1)!.fulfilledTimeStamp!

      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))
      const afterFirst = client.getState()
      client.dispatch(hydrate(env.api, payload))
      expect(client.getState()).toBe(afterFirst)

      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'fulfilled',
              data: post(1, 'older'),
              fulfilledTimeStamp: fulfilledTimeStamp - 1000,
            },
          ],
        }),
      )
      expect(entryOf(client, 1)?.data).toEqual(post(1))

      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'fulfilled',
              data: post(1, 'newer'),
              fulfilledTimeStamp: fulfilledTimeStamp + 1000,
            },
          ],
        }),
      )
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'newer'))
    })

    test('never replaces a request the client is running', async () => {
      const env = setup()
      const client = env.makeStore()
      const clientRequest = client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )

      const expectUnchanged = () => {
        const entry = entryOf(client, 1)
        expect(entry?.status).toBe('pending')
        expect(entry?.data).toBeUndefined()
        expect(entry?.requestId).toBe(clientRequest.requestId)
        expect(
          client.dispatch(env.api.endpoints.getPost.getRunningQuery(1)),
        ).toBe(clientRequest)
      }

      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'fulfilled',
              data: post(1, 'hydrated'),
            },
          ],
        }),
      )
      expectUnchanged()

      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'pending',
              promise: Promise.resolve({ data: post(1, 'hydrated') }),
            },
          ],
        }),
      )
      expectUnchanged()
      await tick()
      expectUnchanged()

      env.resolve('getPost(1)', { data: post(1, 'client') })
      await clientRequest
      await tick()
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'client'))
    })

    test('filters with shouldDehydrateQuery and shouldHydrateQuery', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { data: post(1) })
      await fetchOnServer(env, server, 2, { data: post(2) })
      await fetchOnServer(env, server, 3, { data: post(3) })

      const payload = server.dispatch(
        dehydrate(env.api, {
          shouldDehydrateQuery: (entry) => entry.originalArgs !== 3,
        }),
      )
      expect(payload.queries.map((q) => q.originalArgs)).toEqual([1, 2])

      const client = env.makeStore()
      client.dispatch(
        hydrate(env.api, payload, {
          shouldHydrateQuery: (entry) => entry.originalArgs === 2,
        }),
      )
      expect(Object.keys(client.getState().api.queries)).toEqual(['getPost(2)'])
    })

    test('can be called many times with partial payloads', async () => {
      const env = setup()
      const server = env.makeStore()
      await fetchOnServer(env, server, 1, { data: post(1) })
      const first = server.dispatch(dehydrate(env.api))
      await fetchOnServer(env, server, 2, { data: post(2) })
      const second = server.dispatch(
        dehydrate(env.api, {
          shouldDehydrateQuery: (e) => e.originalArgs === 2,
        }),
      )

      const client = env.makeStore()
      client.dispatch(hydrate(env.api, first))
      client.dispatch(hydrate(env.api, second))
      client.dispatch(hydrate(env.api, first))
      expect(Object.keys(client.getState().api.queries).sort()).toEqual([
        'getPost(1)',
        'getPost(2)',
      ])
    })

    test('warns and does nothing for a bad payload', () => {
      const env = setup()
      const client = env.makeStore()
      const before = client.getState()
      const bad: unknown[] = [
        undefined,
        { version: 2, reducerPath: 'api', queries: [] },
        { version: 1, reducerPath: 'other', queries: [] },
        { version: 1, reducerPath: 'api', queries: 'nope' },
        {
          version: 1,
          reducerPath: 'api',
          queries: [
            { endpointName: 'getPost', originalArgs: 1, status: 'fulfilled' },
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'loading',
              data: 1,
            },
            {
              endpointName: 'addPost',
              originalArgs: 1,
              status: 'fulfilled',
              data: 1,
            },
            {
              endpointName: 'missing',
              originalArgs: 1,
              status: 'fulfilled',
              data: 1,
            },
            { endpointName: 'getPost', originalArgs: 1, status: 'pending' },
          ],
        },
      ]
      for (const payload of bad) {
        client.dispatch(hydrate(env.api, payload as Payload))
      }
      expect(client.getState()).toBe(before)
      expect(warn).toHaveBeenCalledTimes(9)
      expect(warn.mock.calls.map(([message]) => message).join('\n'))
        .toMatchInlineSnapshot(`
        "RTK Query: \`hydrate\` was called without a dehydrated payload.
        RTK Query: \`hydrate\` received a payload with version 2, but only version 1 is supported. Nothing was hydrated.
        RTK Query: \`hydrate\` received a payload for reducerPath "other", but this API uses "api". Nothing was hydrated.
        RTK Query: \`hydrate\` received a payload without a \`queries\` array.
        RTK Query: \`hydrate\` skipped an entry because a fulfilled entry has no \`data\`.
        RTK Query: \`hydrate\` skipped an entry because \`status\` is not "fulfilled", "rejected" or "pending".
        RTK Query: \`hydrate\` skipped an entry for "addPost", which is not a query endpoint of this API.
        RTK Query: \`hydrate\` skipped an entry for "missing", which is not a query endpoint of this API.
        RTK Query: \`hydrate\` skipped an entry because a pending entry has no \`promise\`."
      `)
    })
  })

  describe('entries for keys the client is fetching', () => {
    const fulfilledEntry = (title: string): Payload => ({
      version: 1,
      reducerPath: 'api',
      queries: [
        {
          endpointName: 'getPost',
          originalArgs: 1,
          status: 'fulfilled',
          data: post(1, title),
        },
      ],
    })

    test('the server value wins over a running request with ignoreEarlierFetches and keepRequestState', async () => {
      const env = setup()
      const client = env.makeStore()
      const clientRequest = client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )

      client.dispatch(
        hydrate(env.api, fulfilledEntry('server'), {
          ignoreEarlierFetches: true,
          keepRequestState: true,
        }),
      )
      expect(entryOf(client, 1)).toMatchObject({
        status: 'pending',
        requestId: clientRequest.requestId,
        data: post(1, 'server'),
      })

      env.resolve('getPost(1)', { data: post(1, 'client') })
      const result = await clientRequest
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        data: post(1, 'server'),
      })
      expect(result.data).toEqual(post(1, 'server'))
      expect(providedPostIds(client)).toEqual(['1'])
    })

    test('ignoreEarlierFetches alone writes the entry as fulfilled at once', async () => {
      const env = setup()
      const client = env.makeStore()
      const clientRequest = client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )

      client.dispatch(
        hydrate(env.api, fulfilledEntry('server'), {
          ignoreEarlierFetches: true,
        }),
      )
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        data: post(1, 'server'),
      })

      env.resolve('getPost(1)', { data: post(1, 'client') })
      await clientRequest
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        data: post(1, 'server'),
      })
    })

    test('a running request still settles the status and error', async () => {
      const env = setup()
      const client = env.makeStore()
      const clientRequest = client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )
      client.dispatch(
        hydrate(env.api, fulfilledEntry('server'), {
          ignoreEarlierFetches: true,
          keepRequestState: true,
        }),
      )

      env.resolve('getPost(1)', { error: 'client failed' })
      await clientRequest
      expect(entryOf(client, 1)).toMatchObject({
        status: 'rejected',
        error: 'client failed',
        data: post(1, 'server'),
      })
    })

    test('ignoreEarlierFetches skips rejected entries for a running request', async () => {
      const env = setup()
      const client = env.makeStore()
      const clientRequest = client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )
      client.dispatch(
        hydrate(
          env.api,
          {
            version: 1,
            reducerPath: 'api',
            queries: [
              {
                endpointName: 'getPost',
                originalArgs: 1,
                status: 'rejected',
                error: 'server failed',
              },
            ],
          },
          { ignoreEarlierFetches: true },
        ),
      )
      expect(entryOf(client, 1)).toMatchObject({
        status: 'pending',
        requestId: clientRequest.requestId,
      })
      expect(entryOf(client, 1)?.error).toBeUndefined()

      env.resolve('getPost(1)', { data: post(1, 'client') })
      await clientRequest
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'client'))
    })

    test('ignoreEarlierFetches writes a pending entry once its promise resolves', async () => {
      const env = setup()
      const client = env.makeStore()
      const clientRequest = client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )
      let resolveServer!: (result: { data: Post }) => void
      client.dispatch(
        hydrate(
          env.api,
          {
            version: 1,
            reducerPath: 'api',
            queries: [
              {
                endpointName: 'getPost',
                originalArgs: 1,
                status: 'pending',
                promise: new Promise<{ data: Post }>((resolve) => {
                  resolveServer = resolve
                }),
              },
            ],
          },
          { ignoreEarlierFetches: true, keepRequestState: true },
        ),
      )
      expect(
        client.dispatch(env.api.endpoints.getPost.getRunningQuery(1)),
      ).toBe(clientRequest)

      resolveServer({ data: post(1, 'server') })
      await tick()
      expect(entryOf(client, 1)).toMatchObject({
        status: 'pending',
        data: post(1, 'server'),
      })

      env.resolve('getPost(1)', { data: post(1, 'client') })
      await clientRequest
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        data: post(1, 'server'),
      })
    })

    test('a request started after hydrate writes its data', async () => {
      const env = setup()
      const client = env.makeStore()
      const first = client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )
      client.dispatch(
        hydrate(env.api, fulfilledEntry('server'), {
          ignoreEarlierFetches: true,
        }),
      )
      env.resolve('getPost(1)', { data: post(1, 'first') })
      await first

      const second = client.dispatch(
        env.api.endpoints.getPost.initiate(1, {
          subscribe: false,
          forceRefetch: true,
        }),
      )
      env.resolve('getPost(1)', { data: post(1, 'second') })
      await second
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'second'))
    })
  })

  describe('shouldReplaceEntry', () => {
    const entryAt = (title: string, fulfilledTimeStamp: number): Payload => ({
      version: 1,
      reducerPath: 'api',
      queries: [
        {
          endpointName: 'getPost',
          originalArgs: 1,
          status: 'fulfilled',
          data: post(1, title),
          fulfilledTimeStamp,
        },
      ],
    })

    test('replaces the timestamp comparison', async () => {
      const env = setup()
      const client = env.makeStore()
      await fetchOnServer(env, client, 1, { data: post(1, 'client') })
      const cachedTime = entryOf(client, 1)!.fulfilledTimeStamp!

      const shouldReplaceEntry = vi.fn(() => true)
      client.dispatch(
        hydrate(env.api, entryAt('older', cachedTime - 1000), {
          shouldReplaceEntry,
        }),
      )
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'older'))
      expect(shouldReplaceEntry).toHaveBeenCalledTimes(1)
      expect(shouldReplaceEntry).toHaveBeenCalledWith(
        expect.objectContaining({ endpointName: 'getPost', originalArgs: 1 }),
        expect.objectContaining({
          queryCacheKey: 'getPost(1)',
          status: 'fulfilled',
          data: post(1, 'client'),
        }),
      )

      client.dispatch(
        hydrate(env.api, entryAt('newer', cachedTime + 1000), {
          shouldReplaceEntry: () => false,
        }),
      )
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'older'))
    })

    test('is not called for keys without a cache entry or with a running request', async () => {
      const env = setup()
      const client = env.makeStore()
      const shouldReplaceEntry = vi.fn(() => true)
      client.dispatch(
        hydrate(env.api, entryAt('new', 1), { shouldReplaceEntry }),
      )
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'new'))

      const clientRequest = client.dispatch(
        env.api.endpoints.getPost.initiate(1, {
          subscribe: false,
          forceRefetch: true,
        }),
      )
      client.dispatch(
        hydrate(env.api, entryAt('skipped', 2), { shouldReplaceEntry }),
      )
      expect(shouldReplaceEntry).not.toHaveBeenCalled()
      expect(entryOf(client, 1)?.data).toEqual(post(1, 'new'))
      env.resolve('getPost(1)', { data: post(1, 'client') })
      await clientRequest
    })
  })

  describe('keepRequestState', () => {
    test('only writes data into an entry that has a request', async () => {
      const env = setup()
      const client = env.makeStore()
      await fetchOnServer(env, client, 1, { data: post(1, 'client') })
      const before = entryOf(client, 1)!

      client.dispatch(
        hydrate(
          env.api,
          {
            version: 1,
            reducerPath: 'api',
            queries: [
              {
                endpointName: 'getPost',
                originalArgs: 1,
                status: 'fulfilled',
                data: post(1, 'server'),
                fulfilledTimeStamp: before.fulfilledTimeStamp! + 1000,
              },
              {
                endpointName: 'getPost',
                originalArgs: 2,
                status: 'fulfilled',
                data: post(2),
              },
            ],
          },
          { keepRequestState: true },
        ),
      )
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        requestId: before.requestId,
        fulfilledTimeStamp: before.fulfilledTimeStamp,
        data: post(1, 'server'),
      })
      expect(entryOf(client, 2)).toMatchObject({
        status: 'fulfilled',
        data: post(2),
      })
    })

    test('skips rejected entries for an entry that has a request', async () => {
      const env = setup()
      const client = env.makeStore()
      await fetchOnServer(env, client, 1, { data: post(1, 'client') })
      client.dispatch(
        hydrate(
          env.api,
          {
            version: 1,
            reducerPath: 'api',
            queries: [
              {
                endpointName: 'getPost',
                originalArgs: 1,
                status: 'rejected',
                error: 'server failed',
                startedTimeStamp: Date.now() + 1000,
              },
            ],
          },
          { keepRequestState: true },
        ),
      )
      expect(entryOf(client, 1)).toMatchObject({
        status: 'fulfilled',
        data: post(1, 'client'),
      })
    })
  })
  describe('lifecycles', () => {
    const payloadFor = (): Payload => ({
      version: 1,
      reducerPath: 'api',
      queries: [
        {
          endpointName: 'getPost',
          originalArgs: 1,
          status: 'fulfilled',
          data: post(1),
        },
        {
          endpointName: 'getPost',
          originalArgs: 2,
          status: 'pending',
          promise: Promise.resolve({ data: post(2) }),
        },
      ],
    })

    test('do not run by default', async () => {
      const env = setup()
      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payloadFor()))
      await tick()
      await tick()
      expect(entryOf(client, 2)?.status).toBe('fulfilled')
      expect(env.added).toEqual([])
      expect(env.started).toEqual([])
    })

    test('runLifecycles runs onCacheEntryAdded but not onQueryStarted', async () => {
      const env = setup()
      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payloadFor(), { runLifecycles: true }))
      await tick()
      await tick()
      expect(env.added).toEqual([
        { key: 'getPost(1)', startReason: 'hydrate' },
        { key: 'getPost(2)', startReason: 'hydrate' },
      ])
      expect(env.dataLoaded).toEqual([post(1), post(2)])
      expect(env.started).toEqual([])
    })
  })

  describe('responseSchema', () => {
    const hydrateOne = (
      env: Env,
      store: Store,
      endpointName: 'getValidated' | 'getAsyncValidated' | 'getUnchecked',
      data: unknown,
    ) =>
      store.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName,
              originalArgs: 1,
              status: 'fulfilled',
              data: data as Post,
            },
          ],
        }),
      )

    test('validates hydrated data synchronously', () => {
      const env = setup()
      const client = env.makeStore()
      hydrateOne(env, client, 'getValidated', post(1))
      expect(client.getState().api.queries['getValidated(1)']).toMatchObject({
        status: 'fulfilled',
        data: { ...post(1), validated: true },
      })
    })

    test('validates with an async schema through a request', async () => {
      const env = setup()
      const client = env.makeStore()
      hydrateOne(env, client, 'getAsyncValidated', post(1))
      expect(
        client.getState().api.queries['getAsyncValidated(1)']?.status,
      ).toBe('pending')
      await tick()
      await tick()
      expect(
        client.getState().api.queries['getAsyncValidated(1)'],
      ).toMatchObject({
        status: 'fulfilled',
        data: { ...post(1), validated: true },
      })
    })

    test('reports failures like a fetch', async () => {
      const env = setup()
      const client = env.makeStore()
      hydrateOne(env, client, 'getValidated', { id: 1 })
      await tick()
      await tick()
      expect(env.onSchemaFailure).toHaveBeenCalledOnce()
      const [schemaError, info] = env.onSchemaFailure.mock.calls[0]
      expect(schemaError.schemaName).toBe('responseSchema')
      expect(info).toMatchObject({
        endpoint: 'getValidated',
        queryCacheKey: 'getValidated(1)',
      })
      expect(client.getState().api.queries['getValidated(1)']?.status).toBe(
        'rejected',
      )
    })

    test('catchSchemaFailure turns a failure into an error entry', async () => {
      const env = setup({ catchSchemaFailure: () => 'invalid post' })
      const client = env.makeStore()
      hydrateOne(env, client, 'getValidated', { id: 1 })
      await tick()
      await tick()
      expect(client.getState().api.queries['getValidated(1)']).toMatchObject({
        status: 'rejected',
        error: 'invalid post',
      })
    })

    test('skipSchemaValidation skips it', () => {
      const env = setup()
      const client = env.makeStore()
      hydrateOne(env, client, 'getUnchecked', { id: 1 })
      expect(client.getState().api.queries['getUnchecked(1)']).toMatchObject({
        status: 'fulfilled',
        data: { id: 1 },
      })
    })
  })

  describe('retainFor', () => {
    const payload = (id: number): Payload => ({
      version: 1,
      reducerPath: 'api',
      queries: [
        {
          endpointName: 'getPost',
          originalArgs: id,
          status: 'fulfilled',
          data: post(id),
        },
      ],
    })

    test('keeps unused hydrated entries for max(keepUnusedDataFor, 30) seconds', () => {
      vi.useFakeTimers()
      const env = setup({ keepUnusedDataFor: 5 })
      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload(1)))

      vi.advanceTimersByTime(29_000)
      expect(entryOf(client, 1)).toBeDefined()
      vi.advanceTimersByTime(2_000)
      expect(entryOf(client, 1)).toBeUndefined()
    })

    test('uses keepUnusedDataFor when it is longer', () => {
      vi.useFakeTimers()
      const env = setup({ keepUnusedDataFor: 60 })
      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload(1)))

      vi.advanceTimersByTime(59_000)
      expect(entryOf(client, 1)).toBeDefined()
      vi.advanceTimersByTime(2_000)
      expect(entryOf(client, 1)).toBeUndefined()
    })

    test('can be set per hydrate call', () => {
      vi.useFakeTimers()
      const env = setup({ keepUnusedDataFor: 5 })
      const client = env.makeStore()
      const options: HydrateOptions = { retainFor: 120 }
      client.dispatch(hydrate(env.api, payload(1), options))

      vi.advanceTimersByTime(119_000)
      expect(entryOf(client, 1)).toBeDefined()
      vi.advanceTimersByTime(2_000)
      expect(entryOf(client, 1)).toBeUndefined()
    })

    test('a subscription keeps the entry past retainFor', () => {
      vi.useFakeTimers()
      const env = setup({ keepUnusedDataFor: 5 })
      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload(1)))
      const sub = client.dispatch(env.api.endpoints.getPost.initiate(1))

      vi.advanceTimersByTime(60_000)
      expect(entryOf(client, 1)).toBeDefined()
      sub.unsubscribe()
      vi.advanceTimersByTime(6_000)
      expect(entryOf(client, 1)).toBeUndefined()
    })

    test('applies to hydrated pending entries', async () => {
      vi.useFakeTimers()
      const env = setup({ keepUnusedDataFor: 5 })
      const client = env.makeStore()
      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'pending',
              promise: Promise.resolve({ data: post(1) }),
            },
          ],
        }),
      )
      await vi.advanceTimersByTimeAsync(29_000)
      expect(entryOf(client, 1)?.status).toBe('fulfilled')
      await vi.advanceTimersByTimeAsync(2_000)
      expect(entryOf(client, 1)).toBeUndefined()
    })
  })
  describe('payload edge cases', () => {
    test('a server request aborted after dehydrate is dropped on the client', async () => {
      const env = setup()
      const server = env.makeStore()
      const request = server.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )
      const payload = server.dispatch(
        dehydrate(env.api, { includePending: true }),
      )
      request.abort()
      await request

      const [entry] = payload.queries
      if (entry.status !== 'pending') throw new Error('expected pending')
      await expect(entry.promise).rejects.toThrow()

      const client = env.makeStore()
      client.dispatch(hydrate(env.api, payload))
      await tick()
      await tick()
      expect(entryOf(client, 1)).toBeUndefined()
    })

    test('treat `{ data, error: undefined }` as a fulfilled result', () => {
      const env = setup()
      const value = { data: post(1), error: undefined }
      const thenable = Object.assign(Promise.resolve(value), {
        status: 'fulfilled',
        value,
      })
      const client = env.makeStore()
      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getPost',
              originalArgs: 1,
              status: 'pending',
              promise: thenable as never,
            },
          ],
        }),
      )
      expect(entryOf(client, 1)?.status).toBe('fulfilled')
      expect(entryOf(client, 1)?.data).toEqual(post(1))
    })

    test('validate the data kept in a rejected entry', () => {
      const env = setup()
      const client = env.makeStore()
      client.dispatch(
        hydrate(env.api, {
          version: 1,
          reducerPath: 'api',
          queries: [
            {
              endpointName: 'getValidated',
              originalArgs: 1,
              status: 'rejected',
              error: 'failed',
              data: { id: 1, title: 5 } as never,
            },
            {
              endpointName: 'getValidated',
              originalArgs: 2,
              status: 'rejected',
              error: 'failed',
              data: post(2),
            },
          ],
        }),
      )
      const state = client.getState().api.queries
      expect(state['getValidated(1)']?.status).toBe('rejected')
      expect(state['getValidated(1)']?.data).toBeUndefined()
      expect(state['getValidated(2)']?.data).toEqual({
        ...post(2),
        validated: true,
      })
    })

    test('resolve cacheDataLoaded for a rejected entry that keeps data', async () => {
      const env = setup()
      const client = env.makeStore()
      client.dispatch(
        hydrate(
          env.api,
          {
            version: 1,
            reducerPath: 'api',
            queries: [
              {
                endpointName: 'getPost',
                originalArgs: 1,
                status: 'rejected',
                error: 'failed',
                data: post(1),
              },
            ],
          },
          { runLifecycles: true },
        ),
      )
      await tick()
      expect(env.dataLoaded).toEqual([post(1)])
    })

    test('drop a deferred server value when the entry is reset before it arrives', async () => {
      const env = setup()
      const client = env.makeStore()
      client.dispatch(
        env.api.endpoints.getPost.initiate(1, { subscribe: false }),
      )

      let resolveStream!: (value: { data: Post }) => void
      const stream = new Promise<{ data: Post }>((resolve) => {
        resolveStream = resolve
      })
      client.dispatch(
        hydrate(
          env.api,
          {
            version: 1,
            reducerPath: 'api',
            queries: [
              {
                endpointName: 'getPost',
                originalArgs: 1,
                status: 'pending',
                promise: stream,
              },
            ],
          },
          { ignoreEarlierFetches: true },
        ),
      )
      client.dispatch(env.api.util.resetApiState())
      resolveStream({ data: post(1, 'server') })
      await tick()
      await tick()
      expect(entryOf(client, 1)).toBeUndefined()
    })
  })
})
