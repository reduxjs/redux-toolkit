import type { Middleware, UnknownAction } from '@reduxjs/toolkit'
import { configureStore, createSlice, createAction } from '@reduxjs/toolkit'
import type { CombinedState, QueryCacheKey } from '@reduxjs/toolkit/query'
import { createApi, fakeBaseQuery, QueryStatus } from '@reduxjs/toolkit/query'
import { delay } from 'msw'
import { setupApiStore } from '../../tests/utils/helpers'

let shouldApiResponseSuccess = true

const rehydrateAction = createAction<{ api: CombinedState<any, any, any> }>(
  'persist/REHYDRATE',
)

const baseQuery = (args?: any) => ({ data: args })
const api = createApi({
  baseQuery,
  tagTypes: ['SUCCEED', 'FAILED'],
  endpoints: (build) => ({
    getUser: build.query<{ url: string; success: boolean }, number>({
      query(id) {
        return { url: `user/${id}`, success: shouldApiResponseSuccess }
      },
      providesTags: (result) => (result?.success ? ['SUCCEED'] : ['FAILED']),
    }),
  }),
  extractRehydrationInfo(action, { reducerPath }) {
    if (rehydrateAction.match(action)) {
      return action.payload?.[reducerPath]
    }
    return undefined
  },
})
const { getUser } = api.endpoints

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    token: '1234',
  },
  reducers: {
    setToken(state, action) {
      state.token = action.payload
    },
  },
})

const storeRef = setupApiStore(api, { auth: authSlice.reducer })

describe('buildSlice', () => {
  beforeEach(() => {
    shouldApiResponseSuccess = true
  })

  it('only resets the api state when resetApiState is dispatched', async () => {
    storeRef.store.dispatch({ type: 'unrelated' }) // trigger "registered middleware" into place
    const initialState = storeRef.store.getState()

    await storeRef.store.dispatch(
      getUser.initiate(1, { subscriptionOptions: { pollingInterval: 10 } }),
    )

    const initialQueryState = {
      api: {
        config: {
          focused: true,
          invalidationBehavior: 'delayed',
          keepUnusedDataFor: 60,
          middlewareRegistered: true,
          online: true,
          reducerPath: 'api',
          refetchOnFocus: false,
          refetchOnMountOrArgChange: false,
          refetchOnReconnect: false,
        },
        mutations: {},
        provided: expect.any(Object),
        queries: {
          'getUser(1)': {
            data: {
              success: true,
              url: 'user/1',
            },
            endpointName: 'getUser',
            fulfilledTimeStamp: expect.any(Number),
            originalArgs: 1,
            requestId: expect.any(String),
            startedTimeStamp: expect.any(Number),
            startedSeq: expect.any(Number),
            status: 'fulfilled',
          },
        },
        // Filled some time later
        subscriptions: {},
      },
      auth: {
        token: '1234',
      },
    }

    expect(storeRef.store.getState()).toEqual(initialQueryState)

    storeRef.store.dispatch(api.util.resetApiState())

    expect(storeRef.store.getState()).toEqual(initialState)
  })

  it('replaces previous tags with new provided tags', async () => {
    await storeRef.store.dispatch(getUser.initiate(1))

    expect(
      api.util.selectInvalidatedBy(storeRef.store.getState(), ['SUCCEED']),
    ).toHaveLength(1)
    expect(
      api.util.selectInvalidatedBy(storeRef.store.getState(), ['FAILED']),
    ).toHaveLength(0)

    shouldApiResponseSuccess = false

    storeRef.store.dispatch(getUser.initiate(1)).refetch()

    await delay(10)

    expect(
      api.util.selectInvalidatedBy(storeRef.store.getState(), ['SUCCEED']),
    ).toHaveLength(0)
    expect(
      api.util.selectInvalidatedBy(storeRef.store.getState(), ['FAILED']),
    ).toHaveLength(1)
  })

  it('handles extractRehydrationInfo correctly', async () => {
    await storeRef.store.dispatch(getUser.initiate(1))
    await storeRef.store.dispatch(getUser.initiate(2))

    const stateWithUser = storeRef.store.getState()

    storeRef.store.dispatch(api.util.resetApiState())

    storeRef.store.dispatch(rehydrateAction({ api: stateWithUser.api }))

    const rehydratedState = storeRef.store.getState()
    expect(rehydratedState).toEqual(stateWithUser)
  })
})

describe('`merge` callback', () => {
  const baseQuery = (args?: any) => ({ data: args })

  interface Todo {
    id: string
    text: string
  }

  it('Calls `merge` once there is existing data, and allows mutations of cache state', async () => {
    let mergeCalled = false
    let queryFnCalls = 0
    const todoTexts = ['A', 'B', 'C', 'D']

    const api = createApi({
      baseQuery,
      endpoints: (build) => ({
        getTodos: build.query<Todo[], void>({
          async queryFn() {
            const text = todoTexts[queryFnCalls]
            return { data: [{ id: `${queryFnCalls++}`, text }] }
          },
          merge(currentCacheValue, responseData) {
            mergeCalled = true
            currentCacheValue.push(...responseData)
          },
        }),
      }),
    })

    const storeRef = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })

    const selectTodoEntry = api.endpoints.getTodos.select()

    const res = storeRef.store.dispatch(api.endpoints.getTodos.initiate())
    await res
    expect(mergeCalled).toBe(false)
    const todoEntry1 = selectTodoEntry(storeRef.store.getState())
    expect(todoEntry1.data).toEqual([{ id: '0', text: 'A' }])

    res.refetch()

    await delay(10)

    expect(mergeCalled).toBe(true)
    const todoEntry2 = selectTodoEntry(storeRef.store.getState())

    expect(todoEntry2.data).toEqual([
      { id: '0', text: 'A' },
      { id: '1', text: 'B' },
    ])
  })

  it('Allows returning a different value from `merge`', async () => {
    let firstQueryFnCall = true

    const api = createApi({
      baseQuery,
      endpoints: (build) => ({
        getTodos: build.query<Todo[], void>({
          async queryFn() {
            const item = firstQueryFnCall
              ? { id: '0', text: 'A' }
              : { id: '1', text: 'B' }
            firstQueryFnCall = false
            return { data: [item] }
          },
          merge(currentCacheValue, responseData) {
            return responseData
          },
        }),
      }),
    })

    const storeRef = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })

    const selectTodoEntry = api.endpoints.getTodos.select()

    const res = storeRef.store.dispatch(api.endpoints.getTodos.initiate())
    await res

    const todoEntry1 = selectTodoEntry(storeRef.store.getState())
    expect(todoEntry1.data).toEqual([{ id: '0', text: 'A' }])

    res.refetch()

    await delay(10)

    const todoEntry2 = selectTodoEntry(storeRef.store.getState())

    expect(todoEntry2.data).toEqual([{ id: '1', text: 'B' }])
  })
})

describe('provided tag cleanup', () => {
  it('removes the cache key from tags with a falsy id', async () => {
    const api = createApi({
      baseQuery,
      tagTypes: ['Post'],
      endpoints: (build) => ({
        getPost: build.query<unknown, void>({
          query: () => '/post',
          providesTags: [{ type: 'Post', id: 0 }],
          keepUnusedDataFor: 0,
        }),
      }),
    })

    const storeRef = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })

    const promise = storeRef.store.dispatch(api.endpoints.getPost.initiate())
    await promise
    promise.unsubscribe()

    await delay(10)

    const state = storeRef.store.getState().api
    expect(state.queries).toEqual({})
    expect(Object.values(state.provided.tags.Post ?? {}).flat()).toEqual([])
  })
})

describe('tags shared by several entries', () => {
  let tagsById: Record<number, ('List' | 'Other')[]> = {}
  const api = createApi({
    baseQuery,
    tagTypes: ['List', 'Other'],
    endpoints: (build) => ({
      getItem: build.query<number, number>({
        query: (id) => id,
        providesTags: (_result, _error, id) => tagsById[id],
      }),
    }),
  })
  const storeRef = setupApiStore(api)
  const invalidatedBy = (tag: 'List' | 'Other') =>
    api.util
      .selectInvalidatedBy(storeRef.store.getState(), [tag])
      .map((entry) => entry.originalArgs)

  test('an entry that changes its tags or is removed leaves the other entries in place', async () => {
    tagsById = { 1: ['List'], 2: ['List'], 3: ['List'] }
    const { store } = storeRef
    const first = store.dispatch(api.endpoints.getItem.initiate(1))
    await first
    await store.dispatch(api.endpoints.getItem.initiate(2))
    await store.dispatch(api.endpoints.getItem.initiate(3))
    expect(invalidatedBy('List')).toEqual([1, 2, 3])

    tagsById[1] = ['Other']
    await first.refetch()
    expect(invalidatedBy('List')).toEqual([2, 3])
    expect(invalidatedBy('Other')).toEqual([1])

    store.dispatch(api.util.removeQueryData('getItem', 2))
    expect(invalidatedBy('List')).toEqual([3])
  })

  test('an entry that lists the same tag twice is recorded once', async () => {
    tagsById = { 1: ['List', 'List'] }
    await storeRef.store.dispatch(api.endpoints.getItem.initiate(1))
    expect(
      Object.values(storeRef.store.getState().api.provided.tags.List ?? {}),
    ).toEqual([['getItem(1)']])
  })
})

describe('skipping unneeded reducer work', () => {
  const createTagApi = () =>
    createApi({
      baseQuery,
      tagTypes: ['Item', 'Other'],
      endpoints: (build) => ({
        getItem: build.query<{ id: number }, number>({
          queryFn: (id) => ({ data: { id } }),
          providesTags: (_result, _error, id) => [{ type: 'Item', id }],
        }),
      }),
    })

  function createRecordingStore(api: ReturnType<typeof createTagApi>) {
    const actions: UnknownAction[] = []
    const recorder: Middleware = () => (next) => (action) => {
      actions.push(action as UnknownAction)
      return next(action)
    }
    const store = configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (gDM) => gDM().concat(api.middleware, recorder),
    })
    return { store, actions }
  }

  test('unrelated actions return the same api state reference', () => {
    const api = createTagApi()
    const state = api.reducer(undefined, { type: 'init' })

    expect(api.reducer(state, { type: 'some/unrelated' })).toBe(state)
    expect(api.reducer(state, { type: 'apiSomething/else' })).toBe(state)
  })

  test('still handles actions without the reducerPath prefix', () => {
    const api = createTagApi()
    const initial = api.reducer(undefined, { type: 'init' })

    const offline = api.reducer(initial, api.internalActions.onOffline())
    expect(offline.config.online).toBe(false)
    expect(
      api.reducer(offline, api.internalActions.onOnline()).config.online,
    ).toBe(true)

    const unfocused = api.reducer(initial, api.internalActions.onFocusLost())
    expect(unfocused.config.focused).toBe(false)
    expect(
      api.reducer(unfocused, api.internalActions.onFocus()).config.focused,
    ).toBe(true)
  })

  test('fills in missing keys of a partial preloaded state on Redux init', () => {
    const api = createTagApi()
    const store = configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      preloadedState: {
        api: { queries: {} } as unknown as ReturnType<typeof api.reducer>,
      },
      middleware: (gDM) => gDM().concat(api.middleware),
    })

    expect(store.getState().api).toEqual(
      api.reducer(undefined, { type: 'init' }),
    )
  })

  test('re-dispatching a fulfilled action with unchanged tags does not change state', async () => {
    const api = createTagApi()
    const { store, actions } = createRecordingStore(api)
    await store.dispatch(api.endpoints.getItem.initiate(1))
    await store.dispatch(api.endpoints.getItem.initiate(2))

    const fulfilled = actions.findLast(api.endpoints.getItem.matchFulfilled)!
    const before = store.getState().api

    store.dispatch(fulfilled)

    expect(store.getState().api.provided).toBe(before.provided)
    expect(store.getState().api).toBe(before)
  })

  test('updateProvidedBy only rewrites entries whose tags changed', () => {
    const api = createTagApi()
    const { updateProvidedBy } = api.internalActions
    const queryCacheKey = 'getItem(1)' as QueryCacheKey
    const otherCacheKey = 'getItem(2)' as QueryCacheKey

    const state = api.reducer(
      undefined,
      updateProvidedBy([
        { queryCacheKey, providedTags: [{ type: 'Item', id: 1 }] },
        {
          queryCacheKey: otherCacheKey,
          providedTags: [{ type: 'Item', id: 2 }],
        },
      ]),
    )

    const unchanged = api.reducer(
      state,
      updateProvidedBy([
        { queryCacheKey, providedTags: [{ type: 'Item', id: 1 }] },
      ]),
    )
    expect(unchanged).toBe(state)

    const changed = api.reducer(
      state,
      updateProvidedBy([
        { queryCacheKey, providedTags: [{ type: 'Other', id: 1 }] },
        {
          queryCacheKey: otherCacheKey,
          providedTags: [{ type: 'Item', id: 2 }],
        },
      ]),
    )
    expect(changed.provided.keys[queryCacheKey]).toEqual([
      { type: 'Other', id: 1 },
    ])
    expect(changed.provided.tags.Item[1]).toEqual([])
    expect(changed.provided.tags.Other[1]).toEqual([queryCacheKey])
    expect(changed.provided.keys[otherCacheKey]).toBe(
      state.provided.keys[otherCacheKey],
    )
    expect(changed.provided.tags.Item[2]).toBe(state.provided.tags.Item[2])

    // A later entry for the same key wins, even if it matches the old tags
    const reverted = api.reducer(
      state,
      updateProvidedBy([
        { queryCacheKey, providedTags: [{ type: 'Other', id: 1 }] },
        { queryCacheKey, providedTags: [{ type: 'Item', id: 1 }] },
      ]),
    )
    expect(reverted.provided.keys[queryCacheKey]).toEqual([
      { type: 'Item', id: 1 },
    ])
    expect(reverted.provided.tags.Item[1]).toEqual([queryCacheKey])
    expect(reverted.provided.tags.Other[1]).toEqual([])
  })

  test('updateProvidedBy adds a key once to each bucket, even for repeated tags', () => {
    const api = createTagApi()
    const { updateProvidedBy } = api.internalActions
    const first = 'getItem(1)' as QueryCacheKey
    const second = 'getItem(2)' as QueryCacheKey

    const state = api.reducer(
      undefined,
      updateProvidedBy([
        { queryCacheKey: first, providedTags: [{ type: 'Item', id: 1 }] },
        { queryCacheKey: second, providedTags: [{ type: 'Item', id: 1 }] },
      ]),
    )

    const repeated = api.reducer(
      state,
      updateProvidedBy([
        {
          queryCacheKey: first,
          providedTags: [
            { type: 'Item', id: 2 },
            { type: 'Item', id: 1 },
            { type: 'Item', id: 2 },
            { type: 'Item', id: 1 },
          ],
        },
      ]),
    )

    expect(repeated.provided.tags.Item[1]).toEqual([second, first])
    expect(repeated.provided.tags.Item[2]).toEqual([first])
  })

  describe('rehydrating provided tags', () => {
    const hydrate = createAction<CombinedState<any, any, any>>('hydrate')
    const api = createApi({
      baseQuery: fakeBaseQuery(),
      tagTypes: ['Item'],
      endpoints: (build) => ({
        getItem: build.query<number[], number>({
          queryFn: () => ({ data: [] }),
          providesTags: (tagIds = []) =>
            tagIds.map((id) => ({ type: 'Item' as const, id })),
        }),
      }),
      extractRehydrationInfo(action) {
        return hydrate.match(action) ? action.payload : undefined
      },
    })
    const first = 'getItem(1)' as QueryCacheKey
    const second = 'getItem(2)' as QueryCacheKey

    const provideTags = (arg: number, tagIds: number[]) =>
      api.util.upsertQueryEntries([
        { endpointName: 'getItem', arg, value: tagIds },
      ])

    test('merges tag buckets without duplicating keys', () => {
      const local = api.reducer(undefined, provideTags(1, [1]))
      const incoming = api.reducer(
        api.reducer(undefined, provideTags(1, [1])),
        provideTags(2, [1, 2]),
      )

      const merged = api.reducer(local, hydrate(incoming))

      expect(merged.provided.tags.Item[1]).toEqual([first, second])
      expect(merged.provided.tags.Item[2]).toEqual([second])
      expect(merged.provided.keys).toEqual(incoming.provided.keys)
    })

    test('removes a key from tags the incoming entry does not provide', () => {
      const local = api.reducer(undefined, provideTags(1, [1]))
      const incoming = api.reducer(undefined, provideTags(1, [2]))

      const hydrated = api.reducer(local, hydrate(incoming))
      expect(hydrated.provided.tags.Item[1]).toEqual([])
      expect(hydrated.provided.tags.Item[2]).toEqual([first])

      const restored = api.reducer(hydrated, provideTags(1, [1]))
      expect(restored.provided.tags.Item[1]).toEqual([first])
      expect(restored.provided.tags.Item[2]).toEqual([])
    })

    test('keeps local tags when the incoming entry is still pending', () => {
      const local = api.reducer(undefined, provideTags(1, [1]))
      const settled = api.reducer(undefined, provideTags(1, [2]))
      const incoming = {
        ...settled,
        queries: {
          [first]: { ...settled.queries[first], status: QueryStatus.pending },
        },
      } as typeof settled

      const hydrated = api.reducer(local, hydrate(incoming))

      expect(hydrated.queries[first]).toBe(local.queries[first])
      expect(hydrated.provided).toEqual(local.provided)
    })
  })
})

describe('query cache entry writes', () => {
  test('store subscribers never see a new cache entry in the uninitialized state', async () => {
    const api = createApi({
      baseQuery: async (arg: string) => {
        await delay(1)
        return { data: arg }
      },
      endpoints: (build) => ({
        getThing: build.query<string, string>({ query: (arg) => arg }),
      }),
    })
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })

    const statuses: Array<string | undefined> = []
    const unsubscribeStore = store.subscribe(() => {
      statuses.push(store.getState().api.queries['getThing("a")']?.status)
    })

    const promise = store.dispatch(api.endpoints.getThing.initiate('a'))
    await promise
    unsubscribeStore()

    expect(statuses).toContain('pending')
    expect(statuses).not.toContain('uninitialized')
    expect(statuses.at(-1)).toBe('fulfilled')

    promise.unsubscribe()
  })

  test('a thrown query error provides no tags, while a returned error does', async () => {
    const api = createApi({
      baseQuery: async () => ({ data: null }),
      tagTypes: ['Thing'],
      endpoints: (build) => ({
        thrown: build.query<string, void>({
          queryFn: async () => {
            throw new Error('thrown from queryFn')
          },
          providesTags: ['Thing'],
        }),
        returned: build.query<string, void>({
          queryFn: async () => ({ error: { status: 400, data: 'returned' } }),
          providesTags: ['Thing'],
        }),
      }),
    })
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })

    await store.dispatch(
      api.endpoints.thrown.initiate(undefined, { subscribe: false }),
    )
    await store.dispatch(
      api.endpoints.returned.initiate(undefined, { subscribe: false }),
    )

    expect(
      api.util
        .selectInvalidatedBy(store.getState(), ['Thing'])
        .map((entry) => entry.endpointName),
    ).toEqual(['returned'])
  })
})

describe('rehydration', () => {
  function setupRehydration() {
    const api = createApi({
      baseQuery: fakeBaseQuery<string>(),
      tagTypes: ['Thing'],
      endpoints: (build) => ({
        getThing: build.query<string, string>({
          queryFn: (arg) => {
            if (arg === 'pending') return new Promise(() => {})
            return arg === 'failed' ? { error: 'failed' } : { data: arg }
          },
          providesTags: (_result, _error, id) => [{ type: 'Thing', id }],
        }),
        update: build.mutation<string, string>({
          queryFn: (arg) => {
            if (arg === 'pending') return new Promise(() => {})
            return arg === 'failed' ? { error: 'failed' } : { data: arg }
          },
        }),
      }),
      extractRehydrationInfo(action): CombinedState<any, any, any> | undefined {
        return rehydrateAction.match(action) ? action.payload.api : undefined
      },
    })
    const createStore = () =>
      configureStore({
        reducer: { api: api.reducer },
        middleware: (gDM) => gDM().concat(api.middleware),
      })
    return { api, donor: createStore(), store: createStore() }
  }

  test('restores settled queries with their tags, but not running ones', async () => {
    const { api, donor, store } = setupRehydration()
    const { getThing } = api.endpoints
    await donor.dispatch(getThing.initiate('done'))
    await donor.dispatch(getThing.initiate('failed'))
    donor.dispatch(getThing.initiate('pending'))
    const snapshot = donor.getState()

    store.dispatch(rehydrateAction(snapshot))
    const configBefore = store.getState().api.config
    store.dispatch(rehydrateAction(snapshot))

    const state = store.getState()
    expect(getThing.select('done')(state).data).toBe('done')
    expect(getThing.select('failed')(state).error).toBe('failed')
    expect(getThing.select('pending')(state).status).toBe('uninitialized')
    // redux-persist only merges slices whose reference changed
    expect(state.api.config).not.toBe(configBefore)

    expect(
      api.util
        .selectInvalidatedBy(state, [{ type: 'Thing', id: 'done' }])
        .map((entry) => entry.originalArgs),
    ).toEqual(['done'])
    expect(state.api.provided.tags.Thing.done).toEqual(['getThing("done")'])
  })

  test('restores only settled mutations that have a fixedCacheKey', async () => {
    const { api, donor, store } = setupRehydration()
    const { update } = api.endpoints
    await donor.dispatch(update.initiate('a', { fixedCacheKey: 'done' }))
    await donor.dispatch(update.initiate('failed', { fixedCacheKey: 'failed' }))
    donor.dispatch(update.initiate('pending', { fixedCacheKey: 'pending' }))
    await donor.dispatch(update.initiate('b'))
    expect(Object.keys(donor.getState().api.mutations)).toHaveLength(4)

    store.dispatch(rehydrateAction(donor.getState()))

    const { mutations } = store.getState().api
    expect(Object.keys(mutations).sort()).toEqual(['done', 'failed'])
    expect(mutations.done?.data).toBe('a')
    expect(mutations.failed?.error).toBe('failed')
  })
})

describe('mutation cache entry writes', () => {
  test('a mutation replaced by a newer one with the same fixedCacheKey does not write its error', async () => {
    const settle: Record<
      string,
      (result: { data: string } | { error: string }) => void
    > = {}
    const api = createApi({
      baseQuery: fakeBaseQuery<string>(),
      endpoints: (build) => ({
        update: build.mutation<string, string>({
          queryFn: (arg) =>
            new Promise((resolve) => {
              settle[arg] = resolve
            }),
        }),
      }),
    })
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })
    const start = (arg: string) =>
      store.dispatch(
        api.endpoints.update.initiate(arg, { fixedCacheKey: 'shared' }),
      )
    const older = start('older')
    const newer = start('newer')

    settle.older({ error: 'failed' })
    expect(await older).toEqual({ error: 'failed' })
    expect(store.getState().api.mutations.shared).toMatchObject({
      status: 'pending',
      requestId: newer.requestId,
    })

    settle.newer({ data: 'saved' })
    await newer
    expect(store.getState().api.mutations.shared).toMatchObject({
      status: 'fulfilled',
      data: 'saved',
    })
  })

  test('a mutation result replaces data without structural sharing', async () => {
    const api = createApi({
      baseQuery: fakeBaseQuery(),
      endpoints: (build) => ({
        update: build.mutation<{ items: { id: number }[] }, void>({
          structuralSharing: true,
          queryFn: () => ({ data: { items: [{ id: 1 }] } }),
        }),
      }),
    })
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })

    await store.dispatch(
      api.endpoints.update.initiate(undefined, { fixedCacheKey: 'shared' }),
    )
    const firstData = store.getState().api.mutations.shared?.data
    await store.dispatch(
      api.endpoints.update.initiate(undefined, { fixedCacheKey: 'shared' }),
    )
    const secondData = store.getState().api.mutations.shared?.data

    expect(secondData).toEqual(firstData)
    expect(secondData).not.toBe(firstData)
  })
})
