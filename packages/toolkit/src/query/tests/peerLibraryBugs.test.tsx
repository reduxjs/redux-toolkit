import { configureStore } from '@reduxjs/toolkit'
import {
  createApi,
  fakeBaseQuery,
  retry,
  setupListeners,
  skipToken,
} from '@reduxjs/toolkit/query/react'
import type { BaseQueryFn } from '@reduxjs/toolkit/query/react'
import { act, render, renderHook, screen } from '@testing-library/react'
import * as React from 'react'
import { setupApiStore } from '../../tests/utils/helpers'
import { copyWithStructuralSharing } from '../utils/copyWithStructuralSharing'

// Bugs that TanStack Query and SWR fixed, checked against RTK Query.

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// https://github.com/vercel/swr/pull/4118
// https://github.com/TanStack/query/pull/11305
// https://github.com/TanStack/query/pull/11328
describe('falsy errors', () => {
  const makeApi = (error: string | number | boolean) => {
    const api = createApi({
      baseQuery: fakeBaseQuery<string | number | boolean>(),
      endpoints: (build) => ({
        failingQuery: build.query<string, void>({
          queryFn: () => ({ error }),
        }),
        failingMutation: build.mutation<string, void>({
          queryFn: () => ({ error }),
        }),
      }),
    })
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })
    return { api, store }
  }

  test.each(['', 0, false])(
    'a query that returns { error: %j } is an error',
    async (error) => {
      const { api, store } = makeApi(error)
      const result = await store.dispatch(api.endpoints.failingQuery.initiate())
      expect(result.isSuccess).toBe(false)
      expect(result.isError).toBe(true)
      expect(result.error).toBe(error)
    },
  )

  test('a mutation that returns { error: "" } rejects from unwrap', async () => {
    const { api, store } = makeApi('')
    const outcome = await store
      .dispatch(api.endpoints.failingMutation.initiate())
      .unwrap()
      .then(
        () => 'resolved',
        () => 'rejected',
      )
    expect(outcome).toBe('rejected')
  })

  test('control: a mutation that returns a truthy error rejects from unwrap', async () => {
    const { api, store } = makeApi('failed')
    await expect(
      store.dispatch(api.endpoints.failingMutation.initiate()).unwrap(),
    ).rejects.toBe('failed')
  })

  test('retry() retries a baseQuery that returns { error: "" }', async () => {
    let attempts = 0
    const baseQuery: BaseQueryFn<string, string, string> = () => {
      attempts++
      return attempts === 1 ? { error: '' } : { data: 'ok' }
    }
    const api = createApi({
      baseQuery: retry(baseQuery, { maxRetries: 2, backoff: async () => {} }),
      endpoints: (build) => ({
        item: build.query<string, void>({ query: () => '' }),
      }),
    })
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })
    const result = await store.dispatch(api.endpoints.item.initiate())
    expect(attempts).toBe(2)
    expect(result.data).toBe('ok')
  })
})

describe('infinite query refetches', () => {
  type Cursor = string | null

  const nextCursor: Record<string, string | undefined> = {
    start: 'b',
    b: 'c',
    c: 'd',
    d: undefined,
  }

  const makeApi = () => {
    const requested: Cursor[] = []
    let gate: Promise<unknown> | undefined
    const api = createApi({
      baseQuery: fakeBaseQuery<string>(),
      endpoints: (build) => ({
        pages: build.infiniteQuery<string, string, Cursor>({
          infiniteQueryOptions: {
            initialPageParam: 'c',
            getNextPageParam: (_page, _pages, param) =>
              nextCursor[param ?? 'start'],
          },
          queryFn: async ({ pageParam }) => {
            requested.push(pageParam)
            await gate
            return { data: `page ${pageParam ?? 'start'}` }
          },
        }),
      }),
    })
    return {
      api,
      requested,
      setGate(promise: Promise<unknown> | undefined) {
        gate = promise
      },
    }
  }

  // https://github.com/TanStack/query/pull/11527
  test.each([
    { first: null, expected: [null, 'b'] },
    { first: 'b', expected: ['b', 'c'] },
  ])(
    'a refetch starts from the first cached page when its param is $first',
    async ({ first, expected }) => {
      const { api, requested } = makeApi()
      const { store } = setupApiStore(api, undefined, {
        withoutTestLifecycles: true,
      })
      const { initiate } = api.endpoints.pages
      await store.dispatch(initiate('x', { initialPageParam: first }))
      await store.dispatch(initiate('x', { direction: 'forward' }))
      expect(requested).toEqual(expected)

      requested.length = 0
      const result = await store.dispatch(
        initiate('x', { initialPageParam: 'd', forceRefetch: true }),
      )
      expect(requested).toEqual(expected)
      expect(result.data?.pageParams).toEqual(expected)
    },
  )

  // https://github.com/TanStack/query/pull/10476
  test('aborting a refetch stops it from requesting the remaining pages', async () => {
    const { api, requested, setGate } = makeApi()
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })
    const { initiate } = api.endpoints.pages
    await store.dispatch(initiate('x', { initialPageParam: 'b' }))
    await store.dispatch(initiate('x', { direction: 'forward' }))
    await store.dispatch(initiate('x', { direction: 'forward' }))
    expect(requested).toEqual(['b', 'c', 'd'])

    requested.length = 0
    const gate = createDeferred<void>()
    setGate(gate.promise)
    const refetch = store.dispatch(initiate('x', { forceRefetch: true }))
    await flush()
    expect(requested).toEqual(['b'])

    refetch.abort()
    const result = await refetch
    expect(result.isError).toBe(true)

    gate.resolve()
    await flush()
    expect(requested).toEqual(['b'])
  })

  // https://github.com/TanStack/query/pull/10074
  test('a restored pending entry with cached pages does not duplicate them', async () => {
    const { api, requested } = makeApi()
    const { store: donor } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })
    const { initiate } = api.endpoints.pages
    await donor.dispatch(initiate('x', { initialPageParam: 'b' }))
    await donor.dispatch(initiate('x', { direction: 'forward' }))
    void donor.dispatch(initiate('x', { forceRefetch: true }))
    const saved: ReturnType<typeof donor.getState> = JSON.parse(
      JSON.stringify(donor.getState()),
    )
    expect(saved.api.queries['pages("x")']?.status).toBe('pending')
    await flush()

    const store = configureStore({
      reducer: { api: api.reducer },
      middleware: (gdm) => gdm().concat(api.middleware),
      preloadedState: { api: { ...saved.api, subscriptions: {} } },
    })
    requested.length = 0
    const result = await store.dispatch(initiate('x'))
    expect(result.data?.pageParams).toEqual(['b', 'c'])
    expect(result.data?.pages).toEqual(['page b', 'page c'])
  })
})

// Similar upstream fixes, for mutation callbacks that throw:
// https://github.com/TanStack/query/pull/9675
// https://github.com/TanStack/query/pull/9676
describe('user callbacks that throw while a response is written', () => {
  const makeApi = (throwIn: 'merge' | 'providesTags' | 'transformResponse') => {
    let shouldThrow = false
    const requests = vi.fn()
    const throwIf = (name: typeof throwIn) => {
      if (shouldThrow && throwIn === name) {
        throw new Error(`${name} failed`)
      }
    }
    const api = createApi({
      baseQuery: async () => {
        requests()
        return { data: { value: requests.mock.calls.length } }
      },
      tagTypes: ['Item'],
      endpoints: (build) => ({
        item: build.query<{ value: number }, void>({
          query: () => '',
          transformResponse: (response: { value: number }) => {
            throwIf('transformResponse')
            return response
          },
          merge: (_current, incoming) => {
            throwIf('merge')
            return incoming
          },
          providesTags: () => {
            throwIf('providesTags')
            return ['Item']
          },
        }),
      }),
    })
    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })
    return {
      api,
      store,
      requests,
      setThrow(value: boolean) {
        shouldThrow = value
      },
    }
  }

  test.each(['transformResponse', 'merge', 'providesTags'] as const)(
    'the entry does not stay pending when %s throws',
    async (name) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { api, store, requests, setThrow } = makeApi(name)
      const { initiate, select } = api.endpoints.item
      await store.dispatch(initiate())

      setThrow(true)
      await Promise.allSettled([
        store.dispatch(initiate(undefined, { forceRefetch: true })),
      ])
      await flush()
      expect(requests).toHaveBeenCalledTimes(2)
      expect(select()(store.getState()).status).not.toBe('pending')
    },
  )

  test.each(['transformResponse', 'merge', 'providesTags'] as const)(
    'a later refetch works after %s threw once',
    async (name) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { api, store, setThrow } = makeApi(name)
      const { initiate } = api.endpoints.item
      await store.dispatch(initiate())

      setThrow(true)
      await Promise.allSettled([
        store.dispatch(initiate(undefined, { forceRefetch: true })),
      ])
      setThrow(false)
      const result = await store.dispatch(
        initiate(undefined, { forceRefetch: true }),
      )
      expect(result.isSuccess).toBe(true)
      expect(result.data).toEqual({ value: 3 })
    },
  )
})

// Upstream fix for a mutation result lost when effects restart. The leaked
// entries were found while checking it and have no matching upstream fix.
// https://github.com/TanStack/query/pull/11172
describe('mutation hook cache entries', () => {
  const api = createApi({
    baseQuery: fakeBaseQuery<string>(),
    endpoints: (build) => ({
      remove: build.mutation<number, number>({
        queryFn: async (id) => ({ data: id }),
      }),
    }),
  })
  const storeRef = setupApiStore(api)
  const entryCount = () =>
    Object.keys(storeRef.store.getState().api.mutations).length

  test('control: calls in separate updates leave no entries after unmount', async () => {
    const { result, unmount } = renderHook(
      () => api.endpoints.remove.useMutation(),
      { wrapper: storeRef.wrapper },
    )
    for (const id of [1, 2, 3]) {
      await act(async () => {
        await result.current[0](id)
      })
    }
    expect(entryCount()).toBe(1)
    unmount()
    expect(entryCount()).toBe(0)
  })

  test('several calls in one update leave no entries after unmount', async () => {
    const { result, unmount } = renderHook(
      () => api.endpoints.remove.useMutation(),
      { wrapper: storeRef.wrapper },
    )
    await act(async () => {
      await Promise.all([1, 2, 3].map((id) => result.current[0](id)))
    })
    unmount()
    await flush(120_000)
    expect(entryCount()).toBe(0)
  })

  test('a call made after unmount leaves no entry', async () => {
    const { result, unmount } = renderHook(
      () => api.endpoints.remove.useMutation(),
      { wrapper: storeRef.wrapper },
    )
    const [trigger] = result.current
    unmount()
    await trigger(1)
    await flush(120_000)
    expect(entryCount()).toBe(0)
  })

  test('StrictMode keeps the result of a mutation', async () => {
    const { result, unmount } = renderHook(
      () => api.endpoints.remove.useMutation(),
      { wrapper: storeRef.wrapper, reactStrictMode: true },
    )
    await act(async () => {
      await result.current[0](1)
    })
    expect(result.current[1].data).toBe(1)
    unmount()
    expect(entryCount()).toBe(0)
  })

  test.runIf(React.Activity)(
    'a mutation result survives hiding and showing an Activity',
    async () => {
      function Remove() {
        const [remove, { data, status }] = api.endpoints.remove.useMutation()
        return (
          <button onClick={() => remove(1)}>
            {status} {String(data)}
          </button>
        )
      }
      const App = ({ mode }: { mode: 'visible' | 'hidden' }) => (
        <React.Activity mode={mode}>
          <Remove />
        </React.Activity>
      )
      const { rerender } = render(<App mode="visible" />, {
        wrapper: storeRef.wrapper,
      })
      await act(async () => {
        screen.getByRole('button').click()
        await flush()
      })
      expect(screen.getByRole('button').textContent).toBe('fulfilled 1')

      rerender(<App mode="hidden" />)
      rerender(<App mode="visible" />)
      expect(screen.getByRole('button').textContent).toBe('fulfilled 1')
    },
  )
})

describe('subscriptions and remounts', () => {
  const requests = vi.fn()
  let respond: (arg: string) => Promise<{ data: string } | { error: string }>

  const api = createApi({
    baseQuery: fakeBaseQuery<string>(),
    tagTypes: ['Item'],
    endpoints: (build) => ({
      item: build.query<string, string>({
        queryFn: (arg) => {
          requests(arg)
          return respond(arg)
        },
        providesTags: ['Item'],
      }),
      uncached: build.query<string, string>({
        queryFn: (arg) => {
          requests(arg)
          return respond(arg)
        },
        keepUnusedDataFor: 0,
      }),
    }),
  })
  const storeRef = setupApiStore(api)

  beforeEach(() => {
    requests.mockClear()
    respond = async (arg) => ({ data: `data ${arg}` })
  })

  // https://github.com/TanStack/query/pull/9565
  test('StrictMode with keepUnusedDataFor: 0 sends one request and shows its data', async () => {
    const { result } = renderHook(() => api.endpoints.uncached.useQuery('a'), {
      wrapper: storeRef.wrapper,
      reactStrictMode: true,
    })
    await act(() => flush(1000))
    expect(result.current.data).toBe('data a')
    expect(requests).toHaveBeenCalledTimes(1)
  })

  // https://github.com/vercel/swr/pull/4252
  test('unsubscribing twice does not remove another subscriber', async () => {
    const { initiate } = api.endpoints.item
    const first = storeRef.store.dispatch(initiate('a'))
    const second = storeRef.store.dispatch(initiate('a'))
    await Promise.all([first, second])

    first.unsubscribe()
    first.unsubscribe()
    await flush(120_000)
    expect(storeRef.store.getState().api.queries['item("a")']?.data).toBe(
      'data a',
    )

    second.unsubscribe()
    await flush(120_000)
    expect(storeRef.store.getState().api.queries['item("a")']).toBeUndefined()
  })

  // https://github.com/TanStack/query/pull/12230
  test.runIf(React.Activity)(
    'an arg changed while an Activity is hidden does not fetch the old arg on reveal',
    async () => {
      function Item({ arg }: { arg: string }) {
        const { data } = api.endpoints.item.useQuery(arg, {
          refetchOnMountOrArgChange: true,
        })
        return <div data-testid="data">{data}</div>
      }
      const App = (props: { arg: string; mode: 'visible' | 'hidden' }) => (
        <React.Activity mode={props.mode}>
          <Item arg={props.arg} />
        </React.Activity>
      )
      const { rerender } = render(<App arg="a" mode="visible" />, {
        wrapper: storeRef.wrapper,
      })
      await act(() => flush())
      rerender(<App arg="a" mode="hidden" />)
      await act(() => flush())
      requests.mockClear()

      rerender(<App arg="b" mode="visible" />)
      await act(() => flush())
      expect(requests.mock.calls).toEqual([['b']])
      expect(screen.getByTestId('data').textContent).toBe('data b')
    },
  )

  // https://github.com/TanStack/query/pull/12489
  test('initiate() resolves with fresh data when its tag is invalidated mid-request', async () => {
    const gate = createDeferred<void>()
    let version = 1
    respond = async () => {
      const data = `v${version}`
      await gate.promise
      return { data }
    }
    const request = storeRef.store.dispatch(api.endpoints.item.initiate('a'))
    await flush()
    version = 2
    storeRef.store.dispatch(api.util.invalidateTags(['Item']))
    gate.resolve()
    const result = await request
    expect(result.isSuccess).toBe(true)

    await flush()
    expect(storeRef.store.getState().api.queries['item("a")']?.data).toBe('v2')
  })

  // https://github.com/TanStack/query/pull/9927
  test('focus and polling still refetch after a background refetch fails', async () => {
    const stopListening = setupListeners(storeRef.store.dispatch)
    const { result } = renderHook(
      () =>
        api.endpoints.item.useQuery('a', {
          refetchOnFocus: true,
          pollingInterval: 1000,
        }),
      { wrapper: storeRef.wrapper },
    )
    await act(() => flush())
    expect(result.current.data).toBe('data a')

    respond = async () => ({ error: 'offline' })
    await act(() => flush(1000))
    expect(result.current.isError).toBe(true)
    expect(requests).toHaveBeenCalledTimes(2)

    await act(() => flush(1000))
    expect(requests).toHaveBeenCalledTimes(3)

    respond = async () => ({ data: 'recovered' })
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await flush()
    })
    expect(requests).toHaveBeenCalledTimes(4)
    expect(result.current.data).toBe('recovered')
    expect(result.current.isError).toBe(false)
    stopListening()
  })

  // https://github.com/TanStack/query/pull/9321
  test('initiate(skipToken) sends no request', async () => {
    storeRef.store.dispatch(
      api.endpoints.item.initiate(skipToken as unknown as string),
    )
    await flush()
    expect(requests).not.toHaveBeenCalled()
  })
})

describe('structural sharing', () => {
  // https://github.com/TanStack/query/pull/11512
  test('shares unchanged objects that have their own `constructor` field', () => {
    const previous = { team: { constructor: 'Ferrari', points: 1 }, round: 1 }
    const next = { team: { constructor: 'Ferrari', points: 1 }, round: 2 }
    const result = copyWithStructuralSharing(previous, next)
    expect(result).toEqual(next)
    expect(result.team).toBe(previous.team)
  })

  // https://github.com/TanStack/query/pull/10032
  test('handles data nested 1000 levels deep', () => {
    const nest = () => {
      let value: Record<string, unknown> = { leaf: true }
      for (let i = 0; i < 1000; i++) value = { value }
      return value
    }
    const previous = nest()
    expect(copyWithStructuralSharing(previous, nest())).toBe(previous)
  })

  // https://github.com/TanStack/query/pull/10777
  test('a key that changes from undefined to another key is a change', () => {
    const previous = { a: undefined }
    const next = { b: undefined }
    expect(Object.keys(copyWithStructuralSharing(previous, next))).toEqual([
      'b',
    ])
  })
})
