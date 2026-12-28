import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import { createAction } from '@reduxjs/toolkit'
import * as v from 'valibot'
import {
  actionsReducer,
  hookWaitFor,
  setupApiStore,
} from '../../tests/utils/helpers'
import {
  render,
  renderHook,
  act,
  waitFor,
  screen,
} from '@testing-library/react'
import { delay } from 'msw'

interface Post {
  id: string
  title: string
  contents: string
}

interface FolderT {
  id: number
  children: FolderT[]
}

const baseQuery = vi.fn()
beforeEach(() => baseQuery.mockReset())

const postAddedAction = createAction<string>('postAdded')

const api = createApi({
  baseQuery: (...args: any[]) => {
    const result = baseQuery(...args)
    if (typeof result === 'object' && 'then' in result)
      return result
        .then((data: any) => ({ data, meta: 'meta' }))
        .catch((e: any) => ({ error: e }))
    return { data: result, meta: 'meta' }
  },
  tagTypes: ['Post', 'Folder'],
  endpoints: (build) => ({
    getPosts: build.query<Post[], void>({ query: () => '/posts' }),
    post: build.query<Post, string>({
      query: (id) => `post/${id}`,
      providesTags: ['Post'],
    }),
    updatePost: build.mutation<void, Pick<Post, 'id'> & Partial<Post>>({
      query: ({ id, ...patch }) => ({
        url: `post/${id}`,
        method: 'PATCH',
        body: patch,
      }),
      async onQueryStarted(arg, { dispatch, queryFulfilled, getState }) {
        const currentItem = api.endpoints.post.select(arg.id)(getState())
        if (currentItem?.data) {
          dispatch(
            api.util.upsertQueryData('post', arg.id, {
              ...currentItem.data,
              ...arg,
            }),
          )
        }
      },
      invalidatesTags: (result) => (result ? ['Post'] : []),
    }),
    post2: build.query<Post, string>({
      queryFn: async (id) => {
        await delay(20)
        return { data: { id, title: 'All about cheese.', contents: 'TODO' } }
      },
    }),
    postWithSideEffect: build.query<Post, string>({
      query: (id) => `post/${id}`,
      providesTags: (result) => {
        if (result) {
          return [{ type: 'Post', id: result.id } as const]
        }
        return []
      },
      async onCacheEntryAdded(arg, api) {
        // Verify that lifecycle promise resolution works
        const res = await api.cacheDataLoaded

        // and leave a side effect we can check in the test
        api.dispatch(postAddedAction(res.data.id))
      },
      keepUnusedDataFor: 0.1,
    }),
    getFolder: build.query<FolderT, number>({
      queryFn: async (args) => {
        return {
          data: {
            id: args,
            // Folder contains children that are as well folders
            children: [{ id: 2, children: [] }],
          },
        }
      },
      providesTags: (result, err, args) => [{ type: 'Folder', id: args }],
      onQueryStarted: async (args, queryApi) => {
        const { data } = await queryApi.queryFulfilled

        // Upsert getFolder endpoint with children from response data
        const upsertData = data.children.map((child) => ({
          arg: child.id,
          endpointName: 'getFolder' as const,
          value: child,
        }))

        queryApi.dispatch(api.util.upsertQueryEntries(upsertData))
      },
    }),
  }),
})

const storeRef = setupApiStore(api, { ...actionsReducer })

describe('basic lifecycle', () => {
  let onStart = vi.fn(),
    onError = vi.fn(),
    onSuccess = vi.fn()

  const extendedApi = api.injectEndpoints({
    endpoints: (build) => ({
      test: build.mutation({
        query: (x) => x,
        async onQueryStarted(arg, api) {
          onStart(arg)
          try {
            const result = await api.queryFulfilled
            onSuccess(result)
          } catch (e) {
            onError(e)
          }
        },
      }),
    }),
    overrideExisting: true,
  })

  beforeEach(() => {
    onStart.mockReset()
    onError.mockReset()
    onSuccess.mockReset()
  })

  test('Does basic inserts and upserts', async () => {
    const newPost: Post = {
      id: '3',
      contents: 'Inserted content',
      title: 'Inserted title',
    }
    const insertPromise = storeRef.store.dispatch(
      api.util.upsertQueryData('post', newPost.id, newPost),
    )

    await insertPromise

    const selectPost3 = api.endpoints.post.select(newPost.id)
    const insertedPostEntry = selectPost3(storeRef.store.getState())
    expect(insertedPostEntry.isSuccess).toBe(true)
    expect(insertedPostEntry.data).toEqual(newPost)

    const updatedPost: Post = {
      id: '3',
      contents: 'Updated content',
      title: 'Updated title',
    }

    const updatePromise = storeRef.store.dispatch(
      api.util.upsertQueryData('post', updatedPost.id, updatedPost),
    )

    await updatePromise

    const updatedPostEntry = selectPost3(storeRef.store.getState())

    expect(updatedPostEntry.isSuccess).toBe(true)
    expect(updatedPostEntry.data).toEqual(updatedPost)
  })

  test('success', async () => {
    const { result } = renderHook(
      () => extendedApi.endpoints.test.useMutation(),
      { wrapper: storeRef.wrapper },
    )

    baseQuery.mockResolvedValue('success')

    expect(onStart).not.toHaveBeenCalled()
    expect(baseQuery).not.toHaveBeenCalled()
    act(() => void result.current[0]('arg'))
    expect(onStart).toHaveBeenCalledWith('arg')
    expect(baseQuery).toHaveBeenCalledWith('arg', expect.any(Object), undefined)

    expect(onError).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    await act(() => delay(5))
    expect(onError).not.toHaveBeenCalled()
    expect(onSuccess).toHaveBeenCalledWith({ data: 'success', meta: 'meta' })
  })

  test('error', async () => {
    const { result } = renderHook(
      () => extendedApi.endpoints.test.useMutation(),
      { wrapper: storeRef.wrapper },
    )

    baseQuery.mockRejectedValueOnce('error')

    expect(onStart).not.toHaveBeenCalled()
    expect(baseQuery).not.toHaveBeenCalled()
    act(() => void result.current[0]('arg'))
    expect(onStart).toHaveBeenCalledWith('arg')
    expect(baseQuery).toHaveBeenCalledWith('arg', expect.any(Object), undefined)

    expect(onError).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    await act(() => delay(5))
    expect(onError).toHaveBeenCalledWith({
      error: 'error',
      isUnhandledError: false,
      meta: undefined,
    })
    expect(onSuccess).not.toHaveBeenCalled()
  })
})

describe('upsertQueryData', () => {
  test('inserts cache entry', async () => {
    baseQuery
      .mockResolvedValueOnce({
        id: '3',
        title: 'All about cheese.',
        contents: 'TODO',
      })
      // TODO I have no idea why the query is getting called multiple times,
      // but passing an additional mocked value (_any_ value)
      // seems to silence some annoying "got an undefined result" logging
      .mockResolvedValueOnce(42)
    const { result } = renderHook(() => api.endpoints.post.useQuery('3'), {
      wrapper: storeRef.wrapper,
    })
    await hookWaitFor(() => expect(result.current.isSuccess).toBeTruthy())

    const dataBefore = result.current.data
    expect(dataBefore).toEqual({
      id: '3',
      title: 'All about cheese.',
      contents: 'TODO',
    })

    await act(async () => {
      storeRef.store.dispatch(
        api.util.upsertQueryData('post', '3', {
          id: '3',
          title: 'All about cheese.',
          contents: 'I love cheese!',
        }),
      )
    })

    expect(result.current.data).not.toBe(dataBefore)
    expect(result.current.data).toEqual({
      id: '3',
      title: 'All about cheese.',
      contents: 'I love cheese!',
    })
  })

  test('does update non-existing values', async () => {
    baseQuery
      // throw an error to make sure there is no cached data
      .mockImplementationOnce(async () => {
        throw new Error('failed to load')
      })
      .mockResolvedValueOnce(42)

    // a subscriber is needed to have the data stay in the cache
    // Not sure if this is the wanted behavior, I would have liked
    // it to stay in the cache for the x amount of time the cache
    // is preserved normally after the last subscriber was unmounted
    const { result, rerender } = renderHook(
      () => api.endpoints.post.useQuery('4'),
      { wrapper: storeRef.wrapper },
    )
    await hookWaitFor(() => expect(result.current.isError).toBeTruthy())

    // upsert the data
    act(() => {
      storeRef.store.dispatch(
        api.util.upsertQueryData('post', '4', {
          id: '4',
          title: 'All about cheese',
          contents: 'I love cheese!',
        }),
      )
    })

    // rerender the hook
    rerender()
    // wait until everything has settled
    await hookWaitFor(() => expect(result.current.isSuccess).toBeTruthy())

    // the cached data is returned as the result
    expect(result.current.data).toStrictEqual({
      id: '4',
      title: 'All about cheese',
      contents: 'I love cheese!',
    })
  })

  test('upsert while a normal query is running (success)', async () => {
    const fetchedData = {
      id: '3',
      title: 'All about cheese.',
      contents: 'Yummy',
    }
    baseQuery.mockImplementation(() => delay(20).then(() => fetchedData))
    const upsertedData = {
      id: '3',
      title: 'Data from a SSR Render',
      contents: 'This is just some random data',
    }

    const selector = api.endpoints.post.select('3')
    const fetchRes = storeRef.store.dispatch(api.endpoints.post.initiate('3'))
    const upsertRes = storeRef.store.dispatch(
      api.util.upsertQueryData('post', '3', upsertedData),
    )

    await upsertRes
    let state = selector(storeRef.store.getState())
    expect(state.data).toEqual(upsertedData)

    await fetchRes
    state = selector(storeRef.store.getState())
    expect(state.data).toEqual(fetchedData)
  })
  test('upsert while a normal query is running (rejected)', async () => {
    baseQuery.mockImplementationOnce(async () => {
      await delay(20)
      // eslint-disable-next-line no-throw-literal
      throw 'Error!'
    })
    const upsertedData = {
      id: '3',
      title: 'Data from a SSR Render',
      contents: 'This is just some random data',
    }

    const selector = api.endpoints.post.select('3')
    const fetchRes = storeRef.store.dispatch(api.endpoints.post.initiate('3'))
    const upsertRes = storeRef.store.dispatch(
      api.util.upsertQueryData('post', '3', upsertedData),
    )

    await upsertRes
    let state = selector(storeRef.store.getState())
    expect(state.data).toEqual(upsertedData)
    expect(state.isSuccess).toBeTruthy()

    await fetchRes
    state = selector(storeRef.store.getState())
    expect(state.data).toEqual(upsertedData)
    expect(state.isError).toBeTruthy()
  })
})

describe('upsertQueryEntries', () => {
  const posts: Post[] = [
    { id: '1', contents: 'A', title: 'A' },
    { id: '2', contents: 'B', title: 'B' },
    { id: '3', contents: 'C', title: 'C' },
  ]

  const entriesAction = api.util.upsertQueryEntries([
    { endpointName: 'getPosts', arg: undefined, value: posts },
    ...posts.map((post) => ({
      endpointName: 'postWithSideEffect' as const,
      arg: post.id,
      value: post,
    })),
  ])

  test('Upserts many entries at once', async () => {
    storeRef.store.dispatch(entriesAction)

    const state = storeRef.store.getState()

    expect(api.endpoints.getPosts.select()(state).data).toBe(posts)

    for (const post of posts) {
      expect(api.endpoints.postWithSideEffect.select(post.id)(state).data).toBe(
        post,
      )

      // Should have added tags
      expect(state.api.provided.tags.Post[post.id]).toEqual([
        `postWithSideEffect("${post.id}")`,
      ])
    }
  })

  test('Triggers cache lifecycles and side effects', async () => {
    storeRef.store.dispatch(entriesAction)

    // Tricky timing. The cache data promises will be resolved
    // in microtasks. We need to wait for them. Best to do this
    // in a loop just to avoid a hardcoded delay, but also this
    // needs to complete before `keepUnusedDataFor` expires them.
    await waitFor(
      () => {
        const state = storeRef.store.getState()

        // onCacheEntryAdded should have run for each post,
        // including cache data being resolved
        for (const post of posts) {
          const matchingSideEffectAction = state.actions.find(
            (action) =>
              postAddedAction.match(action) && action.payload === post.id,
          )
          expect(matchingSideEffectAction).toBeTruthy()
        }

        const selectedData =
          api.endpoints.postWithSideEffect.select('1')(state).data

        expect(selectedData).toBe(posts[0])
      },
      { timeout: 150, interval: 5 },
    )

    // The cache data should be removed after the keepUnusedDataFor time,
    // so wait longer than that
    await delay(300)

    const stateAfter = storeRef.store.getState()

    expect(api.endpoints.postWithSideEffect.select('1')(stateAfter).data).toBe(
      undefined,
    )
  })

  test('Handles repeated upserts and async lifecycles', async () => {
    const StateForUpsertFolder = ({ folderId }: { folderId: number }) => {
      const { status } = api.useGetFolderQuery(folderId)

      return (
        <>
          <div>
            Status getFolder with ID (
            {folderId === 1 ? 'original request' : 'upserted'}) {folderId}:{' '}
            <span data-testid={`status-${folderId}`}>{status}</span>
          </div>
        </>
      )
    }

    const Folder = () => {
      const { data, isLoading, isError } = api.useGetFolderQuery(1)

      return (
        <div>
          <h1>Folders</h1>

          {isLoading && <div>Loading...</div>}

          {isError && <div>Error...</div>}

          <StateForUpsertFolder key={`state-${1}`} folderId={1} />
          <StateForUpsertFolder key={`state-${2}`} folderId={2} />
        </div>
      )
    }

    render(<Folder />, { wrapper: storeRef.wrapper })

    await waitFor(() => {
      const { actions } = storeRef.store.getState()
      // Inspection:
      // - 2 inits
      // - 2 pendings, 2 fulfilleds for the hook queries
      // - 2 upserts
      expect(actions.length).toBe(8)
      expect(
        actions.filter((a) => api.util.upsertQueryEntries.match(a)).length,
      ).toBe(2)
    })
    expect(screen.getByTestId('status-2').textContent).toBe('fulfilled')
  })

  describe('invalid entries', () => {
    const extendedApi = api.injectEndpoints({
      overrideExisting: true,
      endpoints: (build) => ({
        throwingTags: build.query<Post, string>({
          query: (id) => `post/${id}`,
          providesTags: () => {
            throw new Error('providesTags failed')
          },
        }),
      }),
    })

    test('skips unknown and mutation endpoints with a warning and writes the rest', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      storeRef.store.dispatch(
        api.util.upsertQueryEntries([
          // @ts-expect-error unknown endpoint
          { endpointName: 'doesNotExist', arg: '1', value: posts[0] },
          // @ts-expect-error mutation endpoint
          { endpointName: 'updatePost', arg: { id: '1' }, value: undefined },
          { endpointName: 'post', arg: '2', value: posts[1] },
        ]),
      )

      const state = storeRef.store.getState()
      expect(api.endpoints.post.select('2')(state).data).toBe(posts[1])
      expect(Object.keys(state.api.queries)).toEqual(['post("2")'])
      expect(warnSpy).toHaveBeenCalledTimes(2)
      expect(warnSpy.mock.calls[0][0]).toMatch(/"doesNotExist"/)
      expect(warnSpy.mock.calls[1][0]).toMatch(/"updatePost"/)

      warnSpy.mockRestore()
    })

    test('a throwing providesTags skips only that entry', () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      storeRef.store.dispatch(
        extendedApi.util.upsertQueryEntries([
          { endpointName: 'post', arg: '1', value: posts[0] },
          { endpointName: 'throwingTags', arg: '2', value: posts[1] },
          {
            endpointName: 'postWithSideEffect',
            arg: posts[2].id,
            value: posts[2],
          },
        ]),
      )

      const state = storeRef.store.getState()
      expect(extendedApi.endpoints.post.select('1')(state).data).toBe(posts[0])
      expect(extendedApi.endpoints.throwingTags.select('2')(state).status).toBe(
        'uninitialized',
      )
      expect(
        extendedApi.endpoints.postWithSideEffect.select(posts[2].id)(state)
          .data,
      ).toBe(posts[2])

      expect(state.api.provided.keys).toEqual({
        'post("1")': [{ type: 'Post' }],
        [`postWithSideEffect("${posts[2].id}")`]: [
          { type: 'Post', id: posts[2].id },
        ],
      })

      expect(errorSpy).toHaveBeenCalledOnce()
      expect(errorSpy.mock.calls[0][0]).toMatch(/"throwingTags"/)

      errorSpy.mockRestore()
    })

    test('warns when a value is a promise', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const promise = Promise.resolve(posts[0])

      storeRef.store.dispatch(
        api.util.upsertQueryEntries([
          // @ts-expect-error promise value
          { endpointName: 'post', arg: '1', value: promise },
        ]),
      )

      expect(warnSpy).toHaveBeenCalledOnce()
      expect(warnSpy.mock.calls[0][0]).toMatch(/is a promise/)

      warnSpy.mockRestore()
    })
  })
})

describe('upsertQueryData failures', () => {
  const schemaApi = createApi({
    baseQuery: fakeBaseQuery(),
    endpoints: (build) => ({
      getThing: build.query<{ id: number }, number>({
        queryFn: (id) => ({ data: { id } }),
        responseSchema: v.object({ id: v.number() }),
      }),
    }),
  })
  const schemaStoreRef = setupApiStore(schemaApi, undefined, {
    withoutTestLifecycles: true,
  })

  test('a responseSchema failure over a fulfilled entry keeps the entry usable', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = schemaStoreRef
    const select = schemaApi.endpoints.getThing.select(1)

    await store.dispatch(schemaApi.endpoints.getThing.initiate(1))
    expect(select(store.getState()).status).toBe('fulfilled')

    await store.dispatch(
      schemaApi.util.upsertQueryData(
        'getThing',
        1,
        // @ts-expect-error invalid value
        { id: 'not a number' },
      ),
    )

    let entry = select(store.getState())
    expect(entry.status).toBe('fulfilled')
    expect(entry.data).toEqual({ id: 1 })

    const refetch = await store.dispatch(
      schemaApi.endpoints.getThing.initiate(1, { forceRefetch: true }),
    )
    expect(refetch.status).toBe('fulfilled')
    expect(refetch.fulfilledTimeStamp).toBeGreaterThan(0)

    entry = select(store.getState())
    expect(entry.status).toBe('fulfilled')
    expect(entry.requestId).toBe(refetch.requestId)

    errorSpy.mockRestore()
  })

  test('responseSchema runs on the resolved value of a promise', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = schemaStoreRef
    const select = schemaApi.endpoints.getThing.select(2)

    await store.dispatch(schemaApi.endpoints.getThing.initiate(2))

    await store.dispatch(
      schemaApi.util.upsertQueryData(
        'getThing',
        2,
        // @ts-expect-error invalid value
        Promise.resolve({ id: 'not a number' }),
      ),
    )

    expect(errorSpy).toHaveBeenCalled()
    let entry = select(store.getState())
    expect(entry.status).toBe('fulfilled')
    expect(entry.data).toEqual({ id: 2 })

    await store.dispatch(
      schemaApi.util.upsertQueryData(
        'getThing',
        2,
        Promise.resolve({ id: 20 }),
      ),
    )

    entry = select(store.getState())
    expect(entry.status).toBe('fulfilled')
    expect(entry.data).toEqual({ id: 20 })

    errorSpy.mockRestore()
  })

  test('a caught schema failure on upsert keeps the entry tags', async () => {
    const caughtApi = createApi({
      baseQuery: fakeBaseQuery(),
      tagTypes: ['Thing', 'Error'],
      catchSchemaFailure: (error) => ({ status: 'CUSTOM_ERROR', error }),
      endpoints: (build) => ({
        getThing: build.query<{ id: number }, number>({
          queryFn: (id) => ({ data: { id } }),
          responseSchema: v.object({ id: v.number() }),
          providesTags: (result) =>
            result ? [{ type: 'Thing', id: result.id }] : ['Error'],
        }),
      }),
    })
    const { store } = setupApiStore(caughtApi, undefined, {
      withoutTestLifecycles: true,
    })

    await store.dispatch(caughtApi.endpoints.getThing.initiate(1))
    const tagsBefore = store.getState().api.provided.keys

    await store.dispatch(
      caughtApi.util.upsertQueryData(
        'getThing',
        1,
        // @ts-expect-error invalid value
        { id: 'not a number' },
      ),
    )

    const state = store.getState()
    expect(caughtApi.endpoints.getThing.select(1)(state).status).toBe(
      'fulfilled',
    )
    expect(state.api.provided.keys).toEqual(tagsBefore)
    expect(state.api.provided.keys).toEqual({
      'getThing(1)': [{ type: 'Thing', id: 1 }],
    })
  })
})

describe('upsertQueryData with a promise', () => {
  type Thing = { id: number; label: string }

  function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  const onQueryStarted = vi.fn()
  const onCacheEntryAdded = vi.fn()
  const transformResponse = vi.fn((raw: number) => ({
    id: raw,
    label: 'from server',
  }))
  const transformErrorResponse = vi.fn((error: unknown) => ({
    transformed: error,
  }))
  let serverDelay = 0

  const promiseApi = createApi({
    baseQuery: async (id: number) => {
      await delay(serverDelay)
      return { data: id }
    },
    tagTypes: ['Thing'],
    endpoints: (build) => ({
      getThing: build.query<Thing, number>({
        query: (id) => id,
        providesTags: ['Thing'],
        transformResponse,
        transformErrorResponse,
        keepUnusedDataFor: 0.01,
        async onQueryStarted(arg, { queryFulfilled }) {
          onQueryStarted(arg)
          await queryFulfilled.catch(() => {})
        },
        async onCacheEntryAdded(arg, { cacheDataLoaded }) {
          onCacheEntryAdded(arg)
          const { data } = await cacheDataLoaded
          onCacheEntryAdded(data)
        },
      }),
    }),
  })
  const promiseStoreRef = setupApiStore(promiseApi, undefined, {
    withoutTestLifecycles: true,
  })

  beforeEach(() => {
    promiseStoreRef.store.dispatch(promiseApi.util.resetApiState())
    onQueryStarted.mockClear()
    onCacheEntryAdded.mockClear()
    transformResponse.mockClear()
    transformErrorResponse.mockClear()
    serverDelay = 0
  })

  const getRunning = (arg: number) =>
    promiseStoreRef.store.dispatch(
      promiseApi.util.getRunningQueryThunk('getThing', arg),
    )

  test('a resolved promise writes a fulfilled entry', async () => {
    const { store } = promiseStoreRef
    const select = promiseApi.endpoints.getThing.select(1)
    const value = deferred<Thing>()

    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, value.promise),
    )

    expect(select(store.getState()).status).toBe('pending')
    const running = getRunning(1)
    expect(running).toBeDefined()
    expect(running?.requestId).toBe(upsert.requestId)
    expect(
      store.dispatch(promiseApi.endpoints.getThing.getRunningQuery(1)),
    ).toBe(running)
    expect(store.dispatch(promiseApi.util.getRunningQueriesThunk())).toEqual([
      running,
    ])

    value.resolve({ id: 1, label: 'upserted' })
    const result = await upsert
    expect(result.status).toBe('fulfilled')
    expect(result.data).toEqual({ id: 1, label: 'upserted' })
    expect(await running).toEqual(result)

    const entry = select(store.getState())
    expect(entry.status).toBe('fulfilled')
    expect(entry.data).toEqual({ id: 1, label: 'upserted' })
    expect(transformResponse).not.toHaveBeenCalled()
    expect(getRunning(1)).toBeUndefined()
  })

  test('a rejected promise writes an error entry', async () => {
    const { store } = promiseStoreRef
    const select = promiseApi.endpoints.getThing.select(1)
    const error = { status: 500, message: 'nope' }

    const result = await store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, Promise.reject(error)),
    )

    expect(result.status).toBe('rejected')
    expect(result.isError).toBe(true)
    expect(result.error).toEqual(error)

    const entry = select(store.getState())
    expect(entry.status).toBe('rejected')
    expect(entry.error).toEqual(error)
    expect(entry.data).toBeUndefined()
    expect(transformErrorResponse).not.toHaveBeenCalled()
    expect(getRunning(1)).toBeUndefined()

    expect(store.getState().api.provided.keys).toEqual({
      'getThing(1)': [{ type: 'Thing' }],
    })
    store.dispatch(promiseApi.util.invalidateTags(['Thing']))
    expect(select(store.getState()).status).toBe('uninitialized')
  })

  test.each([
    [undefined, { message: 'Rejected' }],
    [null, { message: 'Rejected' }],
    [0, 0],
    ['', ''],
  ])(
    'a promise rejected with %j writes an error entry',
    async (reason, storedError) => {
      const { store } = promiseStoreRef

      const result = await store.dispatch(
        promiseApi.util.upsertQueryData('getThing', 1, Promise.reject(reason)),
      )

      expect(result.status).toBe('rejected')
      expect(result.isError).toBe(true)
      expect(result.error).toEqual(storedError)
      expect(result.data).toBeUndefined()
      expect(promiseApi.endpoints.getThing.select(1)(store.getState())).toEqual(
        result,
      )
      expect(store.getState().api.provided.keys).toEqual({
        'getThing(1)': [{ type: 'Thing' }],
      })
    },
  )

  test('a rejected promise over a fulfilled entry leaves the entry unchanged', async () => {
    const { store } = promiseStoreRef
    const select = promiseApi.endpoints.getThing.select(1)

    await store.dispatch(promiseApi.endpoints.getThing.initiate(1))
    const before = select(store.getState())
    expect(before.status).toBe('fulfilled')

    await store.dispatch(
      promiseApi.util.upsertQueryData(
        'getThing',
        1,
        Promise.reject({ status: 500 }),
      ),
    )

    const entry = select(store.getState())
    expect(entry.status).toBe('fulfilled')
    expect(entry.data).toEqual(before.data)
    expect(entry.error).toBeUndefined()
  })

  test('removing the entry settles a pending promise upsert', async () => {
    const { store } = promiseStoreRef
    const value = deferred<Thing>()

    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, value.promise),
    )
    store.dispatch(promiseApi.util.removeQueryData('getThing', 1))

    const result = await upsert
    expect(result.isError).toBe(true)
    expect(result.error).toEqual({ name: 'AbortError', message: 'removed' })
    expect(getRunning(1)).toBeUndefined()

    value.resolve({ id: 1, label: 'late' })
    await delay(1)
    expect(
      promiseApi.endpoints.getThing.select(1)(store.getState()).status,
    ).toBe('uninitialized')
  })

  test('removing the entry settles a promise upsert that started during a fetch', async () => {
    const { store } = promiseStoreRef
    const select = promiseApi.endpoints.getThing.select(1)
    const value = deferred<Thing>()
    serverDelay = 20

    const fetch = store.dispatch(promiseApi.endpoints.getThing.initiate(1))
    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, value.promise),
    )
    expect(getRunning(1)?.requestId).toBe(fetch.requestId)

    store.dispatch(promiseApi.util.removeQueryData('getThing', 1))
    const result = await upsert
    expect(result.error).toEqual({ name: 'AbortError', message: 'removed' })
    fetch.unsubscribe()

    serverDelay = 0
    const refetch = store.dispatch(promiseApi.endpoints.getThing.initiate(1))
    await refetch
    expect(select(store.getState()).data).toEqual({
      id: 1,
      label: 'from server',
    })

    value.resolve({ id: 1, label: 'late' })
    await delay(1)
    expect(select(store.getState()).data).toEqual({
      id: 1,
      label: 'from server',
    })
    refetch.unsubscribe()
  })

  test('a promise over an existing entry does not hold back invalidation', async () => {
    const { store } = promiseStoreRef
    const value = deferred<Thing>()

    const subscription = store.dispatch(
      promiseApi.endpoints.getThing.initiate(1),
    )
    await subscription

    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, value.promise),
    )
    store.dispatch(promiseApi.util.invalidateTags(['Thing']))

    const refetch = getRunning(1)
    expect(refetch).toBeDefined()
    expect(refetch?.requestId).not.toBe(upsert.requestId)
    expect(refetch?.requestId).not.toBe(subscription.requestId)
    expect((await refetch)?.status).toBe('fulfilled')

    value.resolve({ id: 1, label: 'upserted' })
    await upsert
    subscription.unsubscribe()
  })

  test('a promise that creates an entry holds back invalidation until it settles', async () => {
    const { store } = promiseStoreRef
    const value = deferred<Thing>()

    const subscription = store.dispatch(
      promiseApi.endpoints.getThing.initiate(1),
    )
    await subscription

    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 2, value.promise),
    )
    store.dispatch(promiseApi.util.invalidateTags(['Thing']))
    expect(getRunning(1)).toBeUndefined()

    value.resolve({ id: 2, label: 'upserted' })
    await upsert
    const refetch = getRunning(1)
    expect(refetch).toBeDefined()
    expect(refetch?.requestId).not.toBe(subscription.requestId)
    expect((await refetch)?.status).toBe('fulfilled')
    subscription.unsubscribe()
  })

  test('a promise over a fulfilled entry keeps the old data until it resolves', async () => {
    const { store } = promiseStoreRef
    const select = promiseApi.endpoints.getThing.select(1)
    const subscription = store.dispatch(
      promiseApi.endpoints.getThing.initiate(1),
    )
    await subscription
    const value = deferred<Thing>()

    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, value.promise),
    )
    expect(select(store.getState()).status).toBe('fulfilled')
    expect(select(store.getState()).data).toEqual({
      id: 1,
      label: 'from server',
    })
    // the upsert does not own the entry's request state
    expect(getRunning(1)).toBeUndefined()
    expect(
      store.dispatch(promiseApi.endpoints.getThing.getRunningQuery(1)),
    ).toBeUndefined()
    expect(store.dispatch(promiseApi.util.getRunningQueriesThunk())).toEqual([])

    value.resolve({ id: 1, label: 'updated' })
    const result = await upsert
    expect(result.data).toEqual({ id: 1, label: 'updated' })
    expect(select(store.getState()).data).toEqual({ id: 1, label: 'updated' })
    subscription.unsubscribe()
  })

  test('a plain value works as before', async () => {
    const { store } = promiseStoreRef
    const select = promiseApi.endpoints.getThing.select(1)

    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, { id: 1, label: 'plain' }),
    )
    expect(getRunning(1)?.requestId).toBe(upsert.requestId)

    const result = await upsert
    expect(result.status).toBe('fulfilled')
    expect(result.data).toEqual({ id: 1, label: 'plain' })
    expect(select(store.getState()).data).toEqual({ id: 1, label: 'plain' })
    expect(transformResponse).not.toHaveBeenCalled()
    expect(getRunning(1)).toBeUndefined()
  })

  test('getRunningQueryThunk returns a forced refetch while it runs', async () => {
    const { store } = promiseStoreRef

    const subscription = store.dispatch(
      promiseApi.endpoints.getThing.initiate(1),
    )
    await subscription
    serverDelay = 20

    const refetch = store.dispatch(
      promiseApi.endpoints.getThing.initiate(1, {
        subscribe: false,
        forceRefetch: true,
      }),
    )
    const running = getRunning(1)
    expect(running).toBe(refetch)

    const result = await running
    expect(result?.status).toBe('fulfilled')
    expect(result?.requestId).toBe(refetch.requestId)
    expect(getRunning(1)).toBeUndefined()
    subscription.unsubscribe()
  })

  test('the entry is not collected while the promise is pending', async () => {
    const { store } = promiseStoreRef
    const select = promiseApi.endpoints.getThing.select(1)
    const value = deferred<Thing>()

    const upsert = store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, value.promise),
    )
    await delay(50)
    expect(select(store.getState()).status).toBe('pending')
    expect(getRunning(1)).toBeDefined()

    value.resolve({ id: 1, label: 'late' })
    await upsert
    expect(select(store.getState()).data).toEqual({ id: 1, label: 'late' })

    await delay(50)
    expect(select(store.getState()).status).toBe('uninitialized')
  })

  test('lifecycles run as for a plain value', async () => {
    const { store } = promiseStoreRef

    await store.dispatch(
      promiseApi.util.upsertQueryData('getThing', 1, { id: 1, label: 'plain' }),
    )
    await store.dispatch(
      promiseApi.util.upsertQueryData(
        'getThing',
        2,
        Promise.resolve({ id: 2, label: 'promise' }),
      ),
    )
    await delay(1)

    expect(onQueryStarted.mock.calls).toEqual([[1], [2]])
    expect(onCacheEntryAdded.mock.calls).toEqual([
      [1],
      [{ id: 1, label: 'plain' }],
      [2],
      [{ id: 2, label: 'promise' }],
    ])
  })
})

describe('full integration', () => {
  test('success case', async () => {
    baseQuery
      .mockResolvedValueOnce({
        id: '3',
        title: 'All about cheese.',
        contents: 'TODO',
      })
      .mockResolvedValueOnce({
        id: '3',
        title: 'Meanwhile, this changed server-side.',
        contents: 'Delicious cheese!',
      })
      .mockResolvedValueOnce({
        id: '3',
        title: 'Meanwhile, this changed server-side.',
        contents: 'Delicious cheese!',
      })
      .mockResolvedValueOnce(42)
    const { result } = renderHook(
      () => ({
        query: api.endpoints.post.useQuery('3'),
        mutation: api.endpoints.updatePost.useMutation(),
      }),
      { wrapper: storeRef.wrapper },
    )
    await hookWaitFor(() => expect(result.current.query.isSuccess).toBeTruthy())

    expect(result.current.query.data).toEqual({
      id: '3',
      title: 'All about cheese.',
      contents: 'TODO',
    })

    await act(async () => {
      await result.current.mutation[0]({
        id: '3',
        contents: 'Delicious cheese!',
      })
    })

    expect(result.current.query.data).toEqual({
      id: '3',
      title: 'Meanwhile, this changed server-side.',
      contents: 'Delicious cheese!',
    })

    await hookWaitFor(() =>
      expect(result.current.query.data).toEqual({
        id: '3',
        title: 'Meanwhile, this changed server-side.',
        contents: 'Delicious cheese!',
      }),
    )
  })

  test('error case', async () => {
    baseQuery
      .mockResolvedValueOnce({
        id: '3',
        title: 'All about cheese.',
        contents: 'TODO',
      })
      .mockRejectedValueOnce('some error!')
      .mockResolvedValueOnce({
        id: '3',
        title: 'Meanwhile, this changed server-side.',
        contents: 'TODO',
      })
      .mockResolvedValueOnce(42)

    const { result } = renderHook(
      () => ({
        query: api.endpoints.post.useQuery('3'),
        mutation: api.endpoints.updatePost.useMutation(),
      }),
      { wrapper: storeRef.wrapper },
    )
    await hookWaitFor(() => expect(result.current.query.isSuccess).toBeTruthy())

    expect(result.current.query.data).toEqual({
      id: '3',
      title: 'All about cheese.',
      contents: 'TODO',
    })

    await act(async () => {
      await result.current.mutation[0]({
        id: '3',
        contents: 'Delicious cheese!',
      })
    })

    // optimistic update
    expect(result.current.query.data).toEqual({
      id: '3',
      title: 'All about cheese.',
      contents: 'Delicious cheese!',
    })

    // mutation failed - will not invalidate query and not refetch data from the server
    await expect(() =>
      hookWaitFor(
        () =>
          expect(result.current.query.data).toEqual({
            id: '3',
            title: 'Meanwhile, this changed server-side.',
            contents: 'TODO',
          }),
        50,
      ),
    ).rejects.toBeTruthy()

    act(() => void result.current.query.refetch())

    // manually refetching gives up-to-date data
    await hookWaitFor(
      () =>
        expect(result.current.query.data).toEqual({
          id: '3',
          title: 'Meanwhile, this changed server-side.',
          contents: 'TODO',
        }),
      50,
    )
  })

  test('Interop with in-flight requests', async () => {
    await act(async () => {
      const fetchRes = storeRef.store.dispatch(
        api.endpoints.post2.initiate('3'),
      )

      const upsertRes = storeRef.store.dispatch(
        api.util.upsertQueryData('post2', '3', {
          id: '3',
          title: 'Upserted title',
          contents: 'Upserted contents',
        }),
      )

      const selectEntry = api.endpoints.post2.select('3')
      await waitFor(
        () => {
          const entry1 = selectEntry(storeRef.store.getState())
          expect(entry1.data).toEqual({
            id: '3',
            title: 'Upserted title',
            contents: 'Upserted contents',
          })
        },
        { interval: 1, timeout: 15 },
      )
      await waitFor(
        () => {
          const entry2 = selectEntry(storeRef.store.getState())
          expect(entry2.data).toEqual({
            id: '3',
            title: 'All about cheese.',
            contents: 'TODO',
          })
        },
        { interval: 1 },
      )
    })
  })
})
