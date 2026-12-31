import type { ImmutabilityAdapter } from '@reduxjs/toolkit'
import {
  configureStore,
  immerAdapter,
  immerAdapterWithPatches,
  noopAdapter,
} from '@reduxjs/toolkit'
import { buildCreateApi, coreModule, createApi } from '@reduxjs/toolkit/query'
import {
  mutativeAdapterWithPatches,
  nonFreezingMutativeAdapterWithPatches,
} from '../../immutability/tests/mutativeAdapter'

type Post = { id: number; title: string; tags: string[] }

/** Counts calls, to show that the supplied adapter is the one RTKQ uses. */
function spyOnAdapter(adapter: ImmutabilityAdapter) {
  return {
    ...adapter,
    produce: vi.fn(adapter.produce) as ImmutabilityAdapter['produce'],
    patches: {
      produceWithPatches: vi.fn(
        adapter.patches!.produceWithPatches,
      ) as NonNullable<ImmutabilityAdapter['patches']>['produceWithPatches'],
      applyPatches: vi.fn(adapter.patches!.applyPatches) as NonNullable<
        ImmutabilityAdapter['patches']
      >['applyPatches'],
    },
  }
}

describe.each([
  ['Immer', immerAdapterWithPatches, true],
  ['Mutative', mutativeAdapterWithPatches, true],
  ['non-freezing Mutative', nonFreezingMutativeAdapterWithPatches, false],
])('createApi immutability: %s adapter', (_name, baseAdapter, freezes) => {
  function setup() {
    const adapter = spyOnAdapter(baseAdapter)
    let title = 'first'
    const api = createApi({
      immutability: adapter,
      baseQuery: (arg: unknown): { data: unknown } => ({ data: arg }),
      tagTypes: ['Post'],
      endpoints: (build) => ({
        getPost: build.query<Post, number>({
          queryFn: (id) => ({ data: { id, title, tags: ['x'] } }),
          providesTags: (post) =>
            post ? [{ type: 'Post', id: post.title }] : [],
        }),
        getCount: build.query<number, void>({ queryFn: () => ({ data: 1 }) }),
        getMutatingFeed: build.query<Post[], number>({
          queryFn: (id) => ({ data: [{ id, title: 'feed', tags: [] }] }),
          serializeQueryArgs: ({ endpointName }) => endpointName,
          merge: (existing, incoming) => {
            existing.push(...incoming)
          },
          forceRefetch: () => true,
        }),
        getReturningFeed: build.query<Post[], number>({
          queryFn: (id) => ({ data: [{ id, title: 'feed', tags: [] }] }),
          serializeQueryArgs: ({ endpointName }) => endpointName,
          merge: (existing, incoming) => [...existing, ...incoming],
          forceRefetch: () => true,
        }),
        getPages: build.infiniteQuery<Post, string, number>({
          queryFn: ({ pageParam }) => ({
            data: { id: pageParam, title: 'page', tags: [] },
          }),
          infiniteQueryOptions: {
            initialPageParam: 0,
            getNextPageParam: (_last, _all, lastParam) => lastParam + 1,
          },
        }),
      }),
    })
    const store = configureStore({
      reducer: { api: api.reducer },
      middleware: (getDefault) => getDefault().concat(api.middleware),
    })
    return {
      adapter,
      api,
      store,
      setTitle: (next: string) => {
        title = next
      },
    }
  }

  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('routes reducers and patches through the supplied adapter', async () => {
    const { adapter, api, store } = setup()
    await store.dispatch(api.endpoints.getPost.initiate(1))
    expect(adapter.produce).toHaveBeenCalled()

    store.dispatch(
      api.util.updateQueryData('getPost', 1, (draft) => {
        draft.title = 'changed'
      }),
    )
    expect(adapter.patches.produceWithPatches).toHaveBeenCalledTimes(1)
    expect(adapter.patches.applyPatches).toHaveBeenCalled()
  })

  it('leaves freezing cached data to the adapter', async () => {
    const { api, store } = setup()
    const select = () => api.endpoints.getPost.select(1)(store.getState()).data!
    await store.dispatch(api.endpoints.getPost.initiate(1))
    expect(Object.isFrozen(select())).toBe(freezes)

    store.dispatch(
      api.util.updateQueryData('getPost', 1, (draft) => {
        draft.title = 'changed'
      }),
    )
    expect(Object.isFrozen(select())).toBe(freezes)
  })

  it('updates, patches and undoes cached data', async () => {
    const { api, store } = setup()
    const select = () => api.endpoints.getPost.select(1)(store.getState()).data!
    await store.dispatch(api.endpoints.getPost.initiate(1))
    const before = select()

    const update = store.dispatch(
      api.util.updateQueryData('getPost', 1, (draft) => {
        draft.title = 'changed'
      }),
    )
    expect(update.patches).toEqual([
      { op: 'replace', path: ['title'], value: 'changed' },
    ])
    expect(select().title).toBe('changed')
    expect(select().tags).toBe(before.tags)
    expect(
      api.util.selectInvalidatedBy(store.getState(), [
        { type: 'Post', id: 'changed' },
      ]),
    ).toHaveLength(1)

    update.undo()
    expect(select()).toEqual(before)

    store.dispatch(api.util.patchQueryData('getPost', 1, update.patches))
    expect(select().title).toBe('changed')
  })

  it('undoes an update whose recipe returned a replacement', async () => {
    const { api, store } = setup()
    const select = () => api.endpoints.getPost.select(1)(store.getState()).data!
    await store.dispatch(api.endpoints.getPost.initiate(1))
    const before = select()

    const update = store.dispatch(
      api.util.updateQueryData('getPost', 1, (draft) => ({
        ...draft,
        title: 'replaced',
      })),
    )
    expect(select()).toEqual({ ...before, title: 'replaced' })

    update.undo()
    expect(select()).toEqual(before)
  })

  it('replaces data that cannot be drafted with the recipe result', async () => {
    const { adapter, api, store } = setup()
    const select = () => api.endpoints.getCount.select()(store.getState()).data
    await store.dispatch(api.endpoints.getCount.initiate())

    const update = store.dispatch(
      api.util.updateQueryData('getCount', undefined, (count) => count + 1),
    )
    expect(adapter.patches.produceWithPatches).not.toHaveBeenCalled()
    expect(update.patches).toEqual([{ op: 'replace', path: [], value: 2 }])
    expect(select()).toBe(2)

    update.undo()
    expect(select()).toBe(1)
  })

  it.each(['getMutatingFeed', 'getReturningFeed'] as const)(
    'merges new data into the cache entry: %s',
    async (endpointName) => {
      const { api, store } = setup()
      const endpoint = api.endpoints[endpointName]
      await store.dispatch(endpoint.initiate(1))
      const first = endpoint.select(1)(store.getState()).data!
      await store.dispatch(endpoint.initiate(2))

      const merged = endpoint.select(2)(store.getState()).data!
      expect(merged.map((post) => post.id)).toEqual([1, 2])
      expect(merged[0]).toBe(first[0])
      expect(first).toHaveLength(1)
    },
  )

  it('keeps unchanged references and moves tags on refetch', async () => {
    const { api, store, setTitle } = setup()
    const select = () => api.endpoints.getPost.select(1)(store.getState()).data!
    const invalidatedBy = (id: string) =>
      api.util.selectInvalidatedBy(store.getState(), [{ type: 'Post', id }])
    const query = store.dispatch(api.endpoints.getPost.initiate(1))
    await query
    const before = select()

    await query.refetch()
    expect(select()).toBe(before)

    setTitle('second')
    await query.refetch()
    expect(select().title).toBe('second')
    expect(select().tags).toBe(before.tags)
    expect(invalidatedBy('first')).toHaveLength(0)
    expect(invalidatedBy('second')).toHaveLength(1)
  })

  it('updates and undoes infinite query pages', async () => {
    const { api, store } = setup()
    const select = () =>
      api.endpoints.getPages.select('a')(store.getState()).data!
    await store.dispatch(api.endpoints.getPages.initiate('a'))
    await store.dispatch(
      api.endpoints.getPages.initiate('a', { direction: 'forward' }),
    )
    const before = select()
    expect(before.pageParams).toEqual([0, 1])

    const update = store.dispatch(
      api.util.updateQueryData('getPages', 'a', (draft) => {
        draft.pages.pop()
        draft.pageParams.pop()
      }),
    )
    expect(select().pages.map((page) => page.id)).toEqual([0])

    update.undo()
    expect(select()).toEqual(before)
  })

  it('upserts entries over existing data', async () => {
    const { api, store } = setup()
    await store.dispatch(api.endpoints.getPost.initiate(1))
    const post: Post = { id: 1, title: 'upserted', tags: ['x'] }
    store.dispatch(
      api.util.upsertQueryEntries([
        { endpointName: 'getPost', arg: 1, value: post },
        { endpointName: 'getPost', arg: 2, value: { ...post, id: 2 } },
      ]),
    )
    const state = store.getState()
    expect(api.endpoints.getPost.select(1)(state).data).toEqual(post)
    expect(api.endpoints.getPost.select(2)(state).data!.id).toBe(2)
  })
})

describe('createApi immutability option', () => {
  it.each([
    ['immerAdapter', immerAdapter],
    ['noopAdapter', noopAdapter],
  ])('throws for %s, which has no patch support', (_name, immutability) => {
    expect(() =>
      createApi({
        immutability,
        baseQuery: () => ({ data: null }),
        endpoints: () => ({}),
      }),
    ).toThrow(/requires an `immutability` adapter with `patches` support/)
  })

  it('throws if neither coreModule nor createApi was given an adapter', () => {
    const createApiWithoutAdapter = buildCreateApi(
      // @ts-expect-error the options are required
      coreModule(),
    )
    expect(() =>
      createApiWithoutAdapter({
        baseQuery: () => ({ data: null }),
        endpoints: () => ({}),
      }),
    ).toThrow(/requires an `immutability` adapter with `patches` support/)
  })

  it('uses the coreModule adapter unless createApi overrides it', async () => {
    const moduleAdapter = spyOnAdapter(mutativeAdapterWithPatches)
    const apiAdapter = spyOnAdapter(immerAdapterWithPatches)
    const customCreateApi = buildCreateApi(
      coreModule({ immutability: moduleAdapter }),
    )

    async function updateOnce(immutability?: ImmutabilityAdapter) {
      const api = customCreateApi({
        immutability,
        baseQuery: () => ({ data: null }),
        endpoints: (build) => ({
          getPost: build.query<Post, number>({
            queryFn: (id) => ({ data: { id, title: 'first', tags: [] } }),
          }),
        }),
      })
      const store = configureStore({
        reducer: { [api.reducerPath]: api.reducer },
        middleware: (gDM) => gDM().concat(api.middleware),
      })
      await store.dispatch(api.endpoints.getPost.initiate(1))
      store.dispatch(
        api.util.updateQueryData('getPost', 1, (draft) => {
          draft.title = 'updated'
        }),
      )
      expect(
        api.endpoints.getPost.select(1)(store.getState()).data?.title,
      ).toBe('updated')
    }

    await updateOnce(apiAdapter)
    expect(apiAdapter.patches.produceWithPatches).toHaveBeenCalledTimes(1)
    expect(moduleAdapter.produce).not.toHaveBeenCalled()
    expect(moduleAdapter.patches.produceWithPatches).not.toHaveBeenCalled()

    await updateOnce()
    expect(moduleAdapter.patches.produceWithPatches).toHaveBeenCalledTimes(1)
    expect(apiAdapter.patches.produceWithPatches).toHaveBeenCalledTimes(1)
  })
})
