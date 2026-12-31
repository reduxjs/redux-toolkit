import type { SubscriptionSelectors } from '@internal/query/core/buildMiddleware/types'
import { configureStore } from '@reduxjs/toolkit'
import type { TypedInfiniteQueryRef } from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  skipToken,
  useReadQuery,
} from '@reduxjs/toolkit/query/react'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Component, StrictMode, Suspense } from 'react'
import { Provider } from 'react-redux'

interface Page {
  items: string[]
}
interface PageError {
  message: string
}

type FeedRef = TypedInfiniteQueryRef<Page, string, number>

const tick = (ms = 0) =>
  vi.isFakeTimers()
    ? vi.advanceTimersByTimeAsync(ms)
    : new Promise((r) => setTimeout(r, ms))

function setup({
  keepUnusedDataFor = 60,
}: { keepUnusedDataFor?: number } = {}) {
  const calls: [string, number][] = []
  type Waiter = {
    feed: string
    page: number
    settle: (v: { data: Page } | { error: PageError }) => void
  }
  let waiters: Waiter[] = []

  const api = createApi({
    baseQuery: fakeBaseQuery<PageError>(),
    keepUnusedDataFor,
    tagTypes: ['Feed'],
    endpoints: (build) => ({
      getFeed: build.infiniteQuery<Page, string, number>({
        infiniteQueryOptions: {
          initialPageParam: 0,
          getNextPageParam: (_last, _all, lastParam) => lastParam + 1,
          getPreviousPageParam: (_first, _all, firstParam) =>
            firstParam > 0 ? firstParam - 1 : undefined,
        },
        queryFn: ({ queryArg, pageParam }) =>
          new Promise((settle) => {
            calls.push([queryArg, pageParam])
            waiters.push({ feed: queryArg, page: pageParam, settle })
          }),
        providesTags: (_result, _error, feed) => [{ type: 'Feed', id: feed }],
      }),
      bumpFeed: build.mutation<null, string>({
        queryFn: () => ({ data: null }),
        invalidatesTags: (_result, _error, feed) => [
          { type: 'Feed', id: feed },
        ],
      }),
    }),
  })

  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (gDM) => gDM().concat(api.middleware),
    enhancers: (gDE) => gDE({ autoBatch: { type: 'tick' } }),
  })

  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  )

  const getEntry = (feed: string) =>
    api.endpoints.getFeed.select(feed)(store.getState())

  const subscriptionCount = (feed: string) => {
    const selectors = store.dispatch(
      api.internalActions.internal_getRTKQSubscriptions(),
    ) as unknown as SubscriptionSelectors
    return selectors.getSubscriptionCount(`getFeed("${feed}")`)
  }

  /** Settles every waiting request for `feed`, one page at a time. */
  const settle = async (
    feed: string,
    mode: 'data' | 'error' = 'data',
    suffix = '',
  ) => {
    let count = 0
    // A refetch of several pages requests them one after another, so keep
    // settling until nothing is waiting.
    for (let round = 0; round < 10; round++) {
      let settled = 0
      await act(async () => {
        await tick(5)
        const matching = waiters.filter((w) => w.feed === feed)
        waiters = waiters.filter((w) => w.feed !== feed)
        for (const w of matching) {
          w.settle(
            mode === 'error'
              ? { error: { message: `failed ${feed}` } }
              : { data: { items: [`${feed}-${w.page}${suffix}`] } },
          )
        }
        settled = matching.length
      })
      await act(() => tick(5))
      count += settled
      if (!settled && round > 0) break
    }
    return count
  }

  const renderAsync = async (ui: ReactNode) => {
    let r!: ReturnType<typeof render>
    await act(async () => {
      r = render(ui, { wrapper })
    })
    return r
  }

  let readerResult!: ReturnType<typeof useReadQuery<any>> & {
    fetchNextPage: () => unknown
    fetchPreviousPage: () => unknown
  }
  function FeedReader({ queryRef }: { queryRef: FeedRef }) {
    const result = useReadQuery(queryRef)
    readerResult = result as typeof readerResult
    const { data, isFetching, isFetchingNextPage } = result
    return (
      <div data-testid="feed">
        {data.pages.flatMap((p) => p.items).join(',')}
        {isFetchingNextPage ? ' (next)' : isFetching ? ' (fetching)' : ''}
      </div>
    )
  }

  return {
    api,
    store,
    calls,
    settle,
    render: renderAsync,
    getEntry,
    subscriptionCount,
    FeedReader,
    reader: () => readerResult,
  }
}

class ErrorBoundary extends Component<
  { children: ReactNode; onReset?: () => void },
  { error: unknown }
> {
  override state = { error: undefined as unknown }
  static getDerivedStateFromError(error: unknown) {
    return { error }
  }
  override render() {
    if (this.state.error !== undefined) {
      const err = this.state.error
      const message =
        err instanceof Error
          ? err.message
          : (err as PageError | undefined)?.message
      return (
        <div>
          <div data-testid="boundary">error: {String(message)}</div>
          <button
            onClick={() => {
              this.props.onReset?.()
              this.setState({ error: undefined })
            }}
          >
            reset
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

let consoleErrorSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  consoleErrorSpy.mockRestore()
})

describe('useStartInfiniteQuery + useReadQuery', () => {
  function makeParent(
    t: ReturnType<typeof setup>,
    {
      onReset,
      initialPageParam,
    }: { onReset?: () => void; initialPageParam?: number } = {},
  ) {
    let subscription!: {
      refetch: () => unknown
      fetchNextPage: () => unknown
    }
    function Parent({ feed }: { feed: string | typeof skipToken }) {
      const [queryRef, sub] = t.api.endpoints.getFeed.useStartInfiniteQuery(
        feed,
        { initialPageParam },
      )
      subscription = sub
      return (
        <ErrorBoundary onReset={onReset}>
          <Suspense fallback={<div>fallback</div>}>
            {queryRef ? (
              <t.FeedReader queryRef={queryRef} />
            ) : (
              <div>skipped</div>
            )}
          </Suspense>
        </ErrorBoundary>
      )
    }
    return { Parent, parent: () => subscription }
  }

  test('the parent starts the first page; the reader suspends, then shows it', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent feed="a" />)
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(t.calls).toEqual([['a', 0]])
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-0')
    expect(t.calls).toEqual([['a', 0]])
    expect(t.subscriptionCount('a')).toBe(2)
  })

  test('StrictMode starts one request', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(
      <StrictMode>
        <Parent feed="a" />
      </StrictMode>,
    )
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-0')
    expect(t.calls).toEqual([['a', 0]])
  })

  test('fetchNextPage from the reader keeps the pages on screen instead of suspending', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent feed="a" />)
    await t.settle('a')
    await act(async () => {
      t.reader().fetchNextPage()
    })
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('feed').textContent).toBe('a-0 (next)')
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-0,a-1')
    expect(t.calls).toEqual([
      ['a', 0],
      ['a', 1],
    ])
  })

  test('fetchNextPage from the parent shows up in the reader', async () => {
    const t = setup()
    const { Parent, parent } = makeParent(t)
    await t.render(<Parent feed="a" />)
    await t.settle('a')
    await act(async () => {
      parent().fetchNextPage()
    })
    expect(screen.getByTestId('feed').textContent).toBe('a-0 (next)')
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-0,a-1')
  })

  test('the initialPageParam option sets the first page', async () => {
    const t = setup()
    const { Parent } = makeParent(t, { initialPageParam: 5 })
    await t.render(<Parent feed="a" />)
    expect(t.calls).toEqual([['a', 5]])
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-5')
  })

  test('refetch from the parent refetches every page without a fallback', async () => {
    const t = setup()
    const { Parent, parent } = makeParent(t)
    await t.render(<Parent feed="a" />)
    await t.settle('a')
    await act(async () => {
      t.reader().fetchNextPage()
    })
    await t.settle('a')
    await act(async () => {
      parent().refetch()
    })
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('feed').textContent).toBe('a-0,a-1 (fetching)')
    await t.settle('a', 'data', ' v2')
    expect(screen.getByTestId('feed').textContent).toBe('a-0 v2,a-1 v2')
  })

  test('tag invalidation refetches and the reader shows new pages without a fallback', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent feed="a" />)
    await t.settle('a')
    await act(async () => {
      await t.store.dispatch(t.api.endpoints.bumpFeed.initiate('a'))
    })
    await act(() => tick(5))
    expect(screen.queryByText('fallback')).toBeNull()
    await t.settle('a', 'data', ' v2')
    expect(screen.getByTestId('feed').textContent).toBe('a-0 v2')
  })

  test('an arg change suspends on the new feed', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    const { rerender } = await t.render(<Parent feed="a" />)
    await t.settle('a')
    await act(async () => {
      rerender(<Parent feed="b" />)
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('b')
    expect(screen.getByTestId('feed').textContent).toBe('b-0')
  })

  test('skipToken gives an undefined ref and starts no request', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent feed={skipToken} />)
    expect(screen.getByText('skipped')).toBeTruthy()
    expect(t.calls).toEqual([])
  })

  test('an error goes to the boundary, and resetQueryError retries', async () => {
    const t = setup()
    const { Parent } = makeParent(t, {
      onReset: () => {
        t.store.dispatch(t.api.util.resetQueryError('getFeed', 'a'))
      },
    })
    await t.render(<Parent feed="a" />)
    await t.settle('a', 'error')
    expect(screen.getByTestId('boundary').textContent).toBe('error: failed a')
    await act(async () => {
      screen.getByText('reset').click()
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-0')
    expect(t.calls).toEqual([
      ['a', 0],
      ['a', 0],
    ])
  })

  test('a failed next page keeps the pages and does not throw', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent feed="a" />)
    await t.settle('a')
    await act(async () => {
      t.reader().fetchNextPage()
    })
    await t.settle('a', 'error')
    expect(screen.queryByTestId('boundary')).toBeNull()
    expect(screen.getByTestId('feed').textContent).toBe('a-0')
    expect(t.reader().isFetchNextPageError).toBe(true)
  })
})

describe('startQuery on an infinite endpoint', () => {
  function Reader({
    t,
    queryRef,
  }: {
    t: ReturnType<typeof setup>
    queryRef: FeedRef
  }) {
    return (
      <Suspense fallback={<div>fallback</div>}>
        <t.FeedReader queryRef={queryRef} />
      </Suspense>
    )
  }

  test('a ref started outside React is read below Suspense', async () => {
    const t = setup()
    const ref = t.store.dispatch(t.api.endpoints.getFeed.startQuery('a'))
    expect(ref.queryCacheKey).toBe('getFeed("a")')
    expect(t.calls).toEqual([['a', 0]])
    await t.render(<Reader t={t} queryRef={ref} />)
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-0')
    expect(t.calls).toEqual([['a', 0]])
    expect(t.subscriptionCount('a')).toBe(1)
  })

  test('the initialPageParam option sets the first page', async () => {
    const t = setup()
    const ref = t.store.dispatch(
      t.api.endpoints.getFeed.startQuery('a', { initialPageParam: 3 }),
    )
    expect(t.calls).toEqual([['a', 3]])
    await t.render(<Reader t={t} queryRef={ref} />)
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-3')
  })

  test('a serialized ref read after its entry was removed restarts at its initialPageParam', async () => {
    vi.useFakeTimers()
    const t = setup({ keepUnusedDataFor: 0.01 })
    const original = t.store.dispatch(
      t.api.endpoints.getFeed.startQuery('a', {
        initialPageParam: 3,
        retainFor: 0.01,
      }),
    )
    const ref = JSON.parse(JSON.stringify(original)) as typeof original
    expect(ref.initialPageParam).toBe(3)
    await t.settle('a')
    await act(() => tick(1100))
    expect(t.getEntry('a').isUninitialized).toBe(true)
    await t.render(<Reader t={t} queryRef={ref} />)
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('a')
    expect(screen.getByTestId('feed').textContent).toBe('a-3')
    expect(t.calls).toEqual([
      ['a', 3],
      ['a', 3],
    ])
  })
})
