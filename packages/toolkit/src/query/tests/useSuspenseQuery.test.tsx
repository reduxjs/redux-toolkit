import type { SubscriptionSelectors } from '@internal/query/core/buildMiddleware/types'
import type { Middleware, Reducer, UnknownAction } from '@reduxjs/toolkit'
import { configureStore, createSlice } from '@reduxjs/toolkit'
import type { BaseQueryFn } from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  retry,
  skipToken,
  SuspenseResolvedWithoutDataError,
} from '@reduxjs/toolkit/query/react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import type { ComponentType, ReactNode } from 'react'
import * as React from 'react'
import {
  Component,
  StrictMode,
  Suspense,
  useLayoutEffect,
  useState,
  useTransition,
} from 'react'
import { Provider, useSelector } from 'react-redux'

interface Post {
  id: number
  title: string
}
interface PostError {
  message: string
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

// React 18 has no `Activity`
const Activity = (
  React as unknown as {
    Activity?: ComponentType<{
      mode: 'visible' | 'hidden'
      children: ReactNode
    }>
  }
).Activity

function setup({
  keepUnusedDataFor = 60,
  autoBatch = true,
}: { keepUnusedDataFor?: number; autoBatch?: boolean } = {}) {
  const calls: (number | string)[] = []
  type Waiter = {
    key: number | string
    settle: (v: { data: any } | { error: PostError }) => void
  }
  let waiters: Waiter[] = []

  const api = createApi({
    baseQuery: fakeBaseQuery<PostError>(),
    keepUnusedDataFor,
    tagTypes: ['Post'],
    extractRehydrationInfo(action, { reducerPath }) {
      if (action.type === 'hydrate') {
        return (action as UnknownAction & { payload: Record<string, never> })
          .payload[reducerPath]
      }
    },
    endpoints: (build) => ({
      getPost: build.query<Post, number>({
        queryFn: (id) =>
          new Promise((settle) => {
            calls.push(id)
            waiters.push({ key: id, settle })
          }),
        providesTags: (_result, _error, id) => [{ type: 'Post', id }],
      }),
      bumpPost: build.mutation<null, number>({
        queryFn: () => ({ data: null }),
        invalidatesTags: (_result, _error, id) => [{ type: 'Post', id }],
      }),
      getFeed: build.infiniteQuery<Post[], string, number>({
        infiniteQueryOptions: {
          initialPageParam: 0,
          getNextPageParam: (_lastPage, _allPages, lastPageParam) =>
            lastPageParam + 1,
        },
        queryFn: ({ queryArg, pageParam }) =>
          new Promise((settle) => {
            const key = `${queryArg}:${pageParam}`
            calls.push(key)
            waiters.push({ key, settle })
          }),
      }),
    }),
  })

  const settleAll = (
    key: number | string,
    mode: 'data' | 'error',
    suffix = '',
  ) => {
    const matching = waiters.filter((w) => w.key === key)
    waiters = waiters.filter((w) => w.key !== key)
    for (const w of matching) {
      if (mode === 'error') {
        w.settle({ error: { message: `failed ${key}` } })
      } else if (typeof key === 'number') {
        w.settle({ data: { id: key, title: `post ${key}${suffix}` } })
      } else {
        w.settle({ data: [{ id: 0, title: `item ${key}${suffix}` }] })
      }
    }
    return matching.length
  }

  const filterSlice = createSlice({
    name: 'filter',
    initialState: { id: 1 },
    reducers: {
      setId: (state, action: { payload: number }) => {
        state.id = action.payload
      },
    },
  })

  const actions: UnknownAction[] = []
  const logger: Middleware = () => (next) => (action) => {
    if (typeof action === 'object') actions.push(action as UnknownAction)
    return next(action)
  }
  const store = configureStore({
    reducer: {
      [api.reducerPath]: api.reducer as Reducer<ReturnType<typeof api.reducer>>,
      filter: filterSlice.reducer,
    },
    middleware: (gDM) => gDM().prepend(logger).concat(api.middleware),
    enhancers: (gDE) => gDE({ autoBatch }),
  })

  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  )

  const getEntry = (id: number) =>
    api.endpoints.getPost.select(id)(store.getState())

  const settle = async (
    key: number | string,
    mode: 'data' | 'error',
    suffix = '',
  ) => {
    let count = 0
    await act(async () => {
      await tick(5)
      count = settleAll(key, mode, suffix)
    })
    await act(() => tick(5))
    return count
  }

  const renderAsync = async (ui: ReactNode) => {
    let r!: ReturnType<typeof render>
    await act(async () => {
      r = render(ui, { wrapper })
    })
    return r
  }

  function PostView({ id }: { id: number }) {
    const { data } = api.endpoints.getPost.useSuspenseQuery(id)
    return <div data-testid="post">{data.title}</div>
  }

  return {
    api,
    store,
    actions,
    calls,
    settle,
    wrapper,
    render: renderAsync,
    filterSlice,
    getEntry,
    PostView,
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
          : (err as PostError | undefined)?.message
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
let consoleWarnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  consoleErrorSpy.mockRestore()
  consoleWarnSpy.mockRestore()
})

const errorMessages = (): string[] =>
  consoleErrorSpy.mock.calls.map((c: unknown[]) => String(c[0]))

describe('useSuspenseQuery', () => {
  test('first load suspends, then shows data with one request and a real subscription', async () => {
    const t = setup()
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostView id={1} />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle(1, 'data')
    expect((await screen.findByTestId('post')).textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
    await act(() => tick(10))
    const selectors = t.store.dispatch(
      t.api.internalActions.internal_getRTKQSubscriptions(),
    ) as unknown as SubscriptionSelectors
    expect(selectors.getSubscriptionCount('getPost(1)')).toBe(1)
  })

  test('generated named hook works the same as the endpoint hook', async () => {
    const t = setup()
    function NamedView({ id }: { id: number }) {
      const { data } = t.api.useSuspenseGetPostQuery(id)
      return <div data-testid="post">{data.title}</div>
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <NamedView id={1} />
      </Suspense>,
    )
    await t.settle(1, 'data')
    expect((await screen.findByTestId('post')).textContent).toBe('post 1')
  })

  test('StrictMode and two components with the same arg share one request', async () => {
    const t = setup()
    await t.render(
      <StrictMode>
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
          <t.PostView id={1} />
        </Suspense>
      </StrictMode>,
    )
    await t.settle(1, 'data')
    expect(await screen.findAllByTestId('post')).toHaveLength(2)
    expect(t.calls).toEqual([1])
  })

  test.each([
    { autoBatch: true, strict: false, appReadsStore: false },
    { autoBatch: false, strict: false, appReadsStore: false },
    { autoBatch: true, strict: true, appReadsStore: false },
    { autoBatch: true, strict: true, appReadsStore: true },
  ])(
    'arg change inside startTransition keeps old content (React state arg) %o',
    async ({ autoBatch, strict, appReadsStore }) => {
      const t = setup({ autoBatch })
      let start!: (fn: () => void) => void
      let setId!: (id: number) => void
      function StoreCount() {
        const count = useSelector(
          (s: ReturnType<typeof t.store.getState>) =>
            Object.values(s.api.queries).filter((q) => q?.status === 'pending')
              .length,
        )
        return <div data-testid="count">{count}</div>
      }
      function App() {
        const [id, _setId] = useState(1)
        const [isPending, startTransition] = useTransition()
        start = startTransition
        setId = _setId
        return (
          <>
            <div data-testid="pending">{String(isPending)}</div>
            {appReadsStore ? <StoreCount /> : null}
            <Suspense fallback={<div>fallback</div>}>
              <t.PostView id={id} />
            </Suspense>
          </>
        )
      }
      await t.render(
        strict ? (
          <StrictMode>
            <App />
          </StrictMode>
        ) : (
          <App />
        ),
      )
      await t.settle(1, 'data')
      await screen.findByTestId('post')

      await act(async () => {
        start(() => setId(2))
      })
      expect(screen.queryByText('fallback')).toBeNull()
      expect(screen.getByTestId('post').textContent).toBe('post 1')
      expect(screen.getByTestId('pending').textContent).toBe('true')
      expect(t.calls).toEqual([1, 2])

      await t.settle(2, 'data')
      expect((await screen.findByTestId('post')).textContent).toBe('post 2')
      expect(screen.getByTestId('pending').textContent).toBe('false')
      expect(
        errorMessages().filter((m) => m.includes('Cannot update a component')),
      ).toEqual([])
    },
  )

  test('arg change without a transition shows the fallback', async () => {
    const t = setup()
    let setId!: (id: number) => void
    function App() {
      const [id, _setId] = useState(1)
      setId = _setId
      return (
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={id} />
        </Suspense>
      )
    }
    await t.render(<App />)
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      setId(2)
    })
    expect(screen.getByText('fallback')).toBeTruthy()
  })

  test("suspendOn: 'data' keeps previous data on arg change without a transition", async () => {
    const t = setup()
    let setId!: (id: number) => void
    function DataView({ id }: { id: number }) {
      const { data, isFetching } = t.api.endpoints.getPost.useSuspenseQuery(
        id,
        { suspendOn: 'data' },
      )
      return (
        <div data-testid="post">
          {data.title}
          {isFetching ? ' (fetching)' : ''}
        </div>
      )
    }
    function App() {
      const [id, _setId] = useState(1)
      setId = _setId
      return (
        <Suspense fallback={<div>fallback</div>}>
          <DataView id={id} />
        </Suspense>
      )
    }
    await t.render(<App />)
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      setId(2)
    })
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('post 1 (fetching)')
    await t.settle(2, 'data')
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 2'),
    )
  })

  test('arg from Redux state changed inside startTransition still shows the fallback', async () => {
    const t = setup()
    let start!: (fn: () => void) => void
    function StoreView() {
      const id = useSelector((s: { filter: { id: number } }) => s.filter.id)
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id)
      return <div data-testid="post">{data.title}</div>
    }
    function App() {
      const [, startTransition] = useTransition()
      start = startTransition
      return (
        <Suspense fallback={<div>fallback</div>}>
          <StoreView />
        </Suspense>
      )
    }
    await t.render(<App />)
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      start(() => {
        t.store.dispatch(t.filterSlice.actions.setId(2))
      })
    })
    expect(screen.getByText('fallback')).toBeTruthy()
  })

  test('deferArg keeps old content when the arg comes from Redux state', async () => {
    const t = setup()
    function StoreView() {
      const id = useSelector((s: { filter: { id: number } }) => s.filter.id)
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id, {
        deferArg: true,
      })
      return <div data-testid="post">{data.title}</div>
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <StoreView />
      </Suspense>,
    )
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      t.store.dispatch(t.filterSlice.actions.setId(2))
    })
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([1, 2])
    await t.settle(2, 'data')
    expect((await screen.findByTestId('post')).textContent).toBe('post 2')
  })

  test('abandoned render: entry is kept for retainFor after settling, then removed', async () => {
    const t = setup({ keepUnusedDataFor: 0.05 })
    function RetainView({ id }: { id: number }) {
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id, {
        retainFor: 0.1,
      })
      return <div data-testid="post">{data.title}</div>
    }
    const { unmount } = await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <RetainView id={1} />
      </Suspense>,
    )
    expect(t.getEntry(1).isLoading).toBe(true)
    unmount()
    await act(() => tick(200))
    expect(t.getEntry(1).isLoading).toBe(true)
    await t.settle(1, 'data')
    expect(t.getEntry(1).isSuccess).toBe(true)
    // retainFor values under one second are raised to one second
    await act(() => tick(100))
    expect(t.getEntry(1).isSuccess).toBe(true)
    await act(() => tick(1100))
    expect(t.getEntry(1).isUninitialized).toBe(true)
  })

  test('a reader joining with a longer retainFor extends the retention', async () => {
    const t = setup({ keepUnusedDataFor: 0.05 })
    function RetainView({ retainFor }: { retainFor: number }) {
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(1, {
        retainFor,
      })
      return <div data-testid="post">{data.title}</div>
    }
    const { unmount } = await t.render(
      <>
        <Suspense fallback={<div>fallback</div>}>
          <RetainView retainFor={1} />
        </Suspense>
        <Suspense fallback={<div>fallback</div>}>
          <RetainView retainFor={2} />
        </Suspense>
      </>,
    )
    expect(t.calls).toEqual([1])
    unmount()
    await t.settle(1, 'data')
    await act(() => tick(1300))
    expect(t.getEntry(1).isSuccess).toBe(true)
    await act(() => tick(900))
    expect(t.getEntry(1).isUninitialized).toBe(true)
  })

  test('sibling suspended longer than keepUnusedDataFor: entry is retained, no refetch', async () => {
    const t = setup({ keepUnusedDataFor: 0.05 })
    function SiblingView({ id }: { id: number }) {
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id)
      return <div data-testid={`post-${id}`}>{data.title}</div>
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <SiblingView id={1} />
        <SiblingView id={2} />
      </Suspense>,
    )
    await t.settle(1, 'data')
    await act(() => tick(200))
    expect(t.getEntry(1).isSuccess).toBe(true)
    await t.settle(2, 'data')
    await act(() => tick(50))
    expect(screen.getByTestId('post-1').textContent).toBe('post 1')
    expect(screen.getByTestId('post-2').textContent).toBe('post 2')
    expect(t.calls).toEqual([1, 2])
  })

  test.skipIf(!Activity)(
    '<Activity mode="hidden"> keeps showing data when revealed after the entry expired',
    async () => {
      if (!Activity) return
      const ActivityComponent = Activity
      const t = setup({ keepUnusedDataFor: 0.05 })
      let setMode!: (m: 'visible' | 'hidden') => void
      function App() {
        const [mode, _setMode] = useState<'visible' | 'hidden'>('visible')
        setMode = _setMode
        return (
          <ActivityComponent mode={mode}>
            <Suspense fallback={<div>fallback</div>}>
              <t.PostView id={1} />
            </Suspense>
          </ActivityComponent>
        )
      }
      await t.render(<App />)
      await t.settle(1, 'data')
      await screen.findByTestId('post')
      await act(async () => {
        setMode('hidden')
      })
      await act(() => tick(150))
      await act(async () => {
        setMode('visible')
      })
      await act(() => tick(20))
      await t.settle(1, 'data')
      await waitFor(() =>
        expect(screen.getByTestId('post').textContent).toBe('post 1'),
      )
    },
  )

  test('abandoned render with a request that never settles keeps the pending entry and running promise', async () => {
    const t = setup({ keepUnusedDataFor: 0.05 })
    const { unmount } = await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostView id={1} />
      </Suspense>,
    )
    unmount()
    await act(() => tick(200))
    expect(t.getEntry(1).isLoading).toBe(true)
    expect(
      t.store.dispatch(t.api.endpoints.getPost.getRunningQuery(1)),
    ).toBeDefined()
  })

  test('keepUnusedDataFor: 0 does not loop or refetch for a component that commits', async () => {
    const t = setup({ keepUnusedDataFor: 0 })
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle(1, 'data')
    await act(() => tick(50))
    for (let i = 0; i < 3; i++) {
      await t.settle(1, 'data')
      await act(() => tick(20))
    }
    expect(t.calls).toEqual([1])
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(screen.queryByTestId('boundary')).toBeNull()
  })

  test('error goes to the boundary; a plain reset throws the same error again without a new request', async () => {
    const t = setup()
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle(1, 'error')
    expect((await screen.findByTestId('boundary')).textContent).toBe(
      'error: failed 1',
    )
    fireEvent.click(screen.getByText('reset'))
    expect((await screen.findByTestId('boundary')).textContent).toBe(
      'error: failed 1',
    )
    expect(t.calls).toEqual([1])
  })

  test('error boundary reset with api.util.resetQueryError suspends again, then shows data', async () => {
    const t = setup()
    await t.render(
      <ErrorBoundary
        onReset={() => {
          t.store.dispatch(t.api.util.resetQueryError('getPost', 1))
        }}
      >
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle(1, 'error')
    await screen.findByTestId('boundary')
    await act(async () => {
      fireEvent.click(screen.getByText('reset'))
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle(1, 'data')
    expect((await screen.findByTestId('post')).textContent).toBe('post 1')
    expect(t.calls).toEqual([1, 1])
  })

  test('resetQueryError does not refetch an entry that has data', async () => {
    const t = setup()
    const query = t.store.dispatch(t.api.endpoints.getPost.initiate(1))
    await t.settle(1, 'data')
    await query
    const reset = await t.store.dispatch(
      t.api.util.resetQueryError('getPost', 1),
    )
    await act(() => tick(20))
    expect(reset.data).toEqual({ id: 1, title: 'post 1' })
    expect(t.calls).toEqual([1])
    query.unsubscribe()
  })

  test('resetQueryError does not refetch infinite query pages that loaded', async () => {
    const t = setup()
    const query = t.store.dispatch(t.api.endpoints.getFeed.initiate('a'))
    await t.settle('a:0', 'data')
    await query
    await t.store.dispatch(t.api.util.resetQueryError('getFeed', 'a'))
    await act(() => tick(20))
    expect(t.calls).toEqual(['a:0'])
    query.unsubscribe()
  })

  test('skipToken does not suspend', async () => {
    const t = setup()
    function SkippedView() {
      const result = t.api.endpoints.getPost.useSuspenseQuery(skipToken)
      return <div data-testid="post">{String(result.isUninitialized)}</div>
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <SkippedView />
      </Suspense>,
    )
    expect(screen.getByTestId('post').textContent).toBe('true')
    expect(t.calls).toEqual([])
  })

  test('a skip option is ignored; only skipToken skips', async () => {
    const t = setup()
    function View() {
      const result = t.api.endpoints.getPost.useSuspenseQuery(1, {
        // @ts-expect-error untyped callers can still pass it
        skip: true,
      })
      return <div data-testid="post">{result.data.title}</div>
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <View />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle(1, 'data')
    expect((await screen.findByTestId('post')).textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
  })

  test('refetch keeps showing data, no fallback', async () => {
    const t = setup()
    let refetch!: () => unknown
    function RefetchView({ id }: { id: number }) {
      const result = t.api.endpoints.getPost.useSuspenseQuery(id)
      refetch = result.refetch
      return (
        <div data-testid="post">
          {result.data.title}
          {result.isFetching ? ' (fetching)' : ''}
        </div>
      )
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <RefetchView id={1} />
      </Suspense>,
    )
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      refetch()
    })
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 (fetching)'),
    )
    expect(screen.queryByText('fallback')).toBeNull()
    await t.settle(1, 'data', ' v2')
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 v2'),
    )
    expect(screen.queryByText('fallback')).toBeNull()
  })

  test('resetApiState while suspended: stays suspended, starts a new request and shows its data', async () => {
    const t = setup()
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
        </Suspense>
      </ErrorBoundary>,
    )
    await act(async () => {
      t.store.dispatch(t.api.util.resetApiState())
    })
    await act(() => tick(20))
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(screen.queryByTestId('boundary')).toBeNull()
    await t.settle(1, 'data')
    await act(() => tick(20))
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(screen.queryByTestId('boundary')).toBeNull()
  })

  test('abandoned render that joined a request started elsewhere: entry is kept for retainFor', async () => {
    const t = setup({ keepUnusedDataFor: 0.05 })
    t.store.dispatch(t.api.endpoints.getPost.initiate(1, { subscribe: false }))
    function RetainView({ id }: { id: number }) {
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id, {
        retainFor: 1,
      })
      return <div data-testid="post">{data.title}</div>
    }
    const { unmount } = await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <RetainView id={1} />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    unmount()
    await t.settle(1, 'data')
    expect(t.calls).toEqual([1])
    await act(() => tick(500))
    expect(t.getEntry(1).isSuccess).toBe(true)
    await act(() => tick(700))
    expect(t.getEntry(1).isUninitialized).toBe(true)
  })

  test('retainFor counts from when the request settles, not from when a committed reader unmounts', async () => {
    const t = setup({ keepUnusedDataFor: 0.05 })
    function RetainView({ id }: { id: number }) {
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id, {
        retainFor: 1,
      })
      return <div data-testid="post">{data.title}</div>
    }
    const { unmount } = await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <RetainView id={1} />
      </Suspense>,
    )
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    await act(() => tick(600))
    unmount()
    await act(() => tick(200))
    expect(t.getEntry(1).isSuccess).toBe(true)
    await act(() => tick(400))
    expect(t.getEntry(1).isUninitialized).toBe(true)
  })

  test('pollingInterval refetches in the background without a fallback', async () => {
    const t = setup()
    function PollingView({ id }: { id: number }) {
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id, {
        pollingInterval: 50,
      })
      return <div data-testid="post">{data.title}</div>
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <PollingView id={1} />
      </Suspense>,
    )
    await t.settle(1, 'data')
    expect((await screen.findByTestId('post')).textContent).toBe('post 1')
    await waitFor(() => expect(t.calls).toEqual([1, 1]))
    expect(screen.queryByText('fallback')).toBeNull()
    await t.settle(1, 'data', ' v2')
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 v2'),
    )
    expect(screen.queryByText('fallback')).toBeNull()
  })

  test('refetchOnMountOrArgChange shows cached data while refetching', async () => {
    const t = setup()
    const first = await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostView id={1} />
      </Suspense>,
    )
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    first.unmount()

    function RefetchingView({ id }: { id: number }) {
      const { data, isFetching } = t.api.endpoints.getPost.useSuspenseQuery(
        id,
        { refetchOnMountOrArgChange: true },
      )
      return (
        <div data-testid="post">
          {data.title}
          {isFetching ? ' (fetching)' : ''}
        </div>
      )
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <RefetchingView id={1} />
      </Suspense>,
    )
    expect(screen.queryByText('fallback')).toBeNull()
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 (fetching)'),
    )
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data', ' v2')
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 v2'),
    )
  })

  test('promise identity: initiate returns a new object per call; running lookup is stable while pending', async () => {
    const t = setup()
    const p1 = t.store.dispatch(
      t.api.endpoints.getPost.initiate(1, { subscribe: false }),
    )
    const p2 = t.store.dispatch(
      t.api.endpoints.getPost.initiate(1, { subscribe: false }),
    )
    const r1 = t.store.dispatch(t.api.endpoints.getPost.getRunningQuery(1))
    const r2 = t.store.dispatch(t.api.endpoints.getPost.getRunningQuery(1))
    expect(p1).not.toBe(p2)
    expect(r1).toBe(p1)
    expect(r2).toBe(r1)
    const p3 = t.store.dispatch(
      t.api.endpoints.getPost.initiate(1, {
        subscribe: false,
        forceRefetch: true,
      }),
    )
    expect(t.store.dispatch(t.api.endpoints.getPost.getRunningQuery(1))).toBe(
      r1,
    )
    await t.settle(1, 'data')
    await Promise.all([p1, p2, p3])
    expect(
      t.store.dispatch(t.api.endpoints.getPost.getRunningQuery(1)),
    ).toBeUndefined()
    expect(t.calls).toEqual([1])
  })

  test('tear probe: every reader shows the same post at every commit', async () => {
    const t = setup()
    const mismatches: string[][] = []
    let start!: (fn: () => void) => void
    let setId!: (id: number) => void
    let refetch!: () => unknown
    function Reader({ id }: { id: number }) {
      const result = t.api.endpoints.getPost.useSuspenseQuery(id)
      refetch = result.refetch
      useLayoutEffect(() => {
        const texts = Array.from(
          document.querySelectorAll('[data-testid="reader"]'),
          (el) => el.textContent ?? '',
        )
        if (new Set(texts).size > 1) mismatches.push(texts)
      })
      return <div data-testid="reader">{result.data.title}</div>
    }
    function App() {
      const [id, _setId] = useState(1)
      const [, startTransition] = useTransition()
      start = startTransition
      setId = _setId
      return (
        <Suspense fallback={<div>fallback</div>}>
          <Reader id={id} />
          <Reader id={id} />
          <Reader id={id} />
        </Suspense>
      )
    }
    await t.render(<App />)
    await t.settle(1, 'data')
    await screen.findAllByTestId('reader')
    await act(async () => {
      start(() => setId(2))
    })
    await act(async () => {
      refetch()
    })
    await t.settle(1, 'data', ' v2')
    await waitFor(() =>
      expect(
        screen.getAllByTestId('reader').map((el) => el.textContent),
      ).toEqual(['post 1 v2', 'post 1 v2', 'post 1 v2']),
    )
    await t.settle(2, 'data')
    await waitFor(() =>
      expect(
        screen.getAllByTestId('reader').map((el) => el.textContent),
      ).toEqual(['post 2', 'post 2', 'post 2']),
    )
    expect(mismatches).toEqual([])
  })

  test('a reader that mounts while a transition is pending reads the committed arg without a fallback', async () => {
    const t = setup()
    let start!: (fn: () => void) => void
    let setId!: (id: number) => void
    let showExtra!: () => void
    function App() {
      const [id, _setId] = useState(1)
      const [extra, setExtra] = useState(false)
      const [, startTransition] = useTransition()
      start = startTransition
      setId = _setId
      showExtra = () => setExtra(true)
      return (
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={id} />
          {extra ? <t.PostView id={id} /> : null}
        </Suspense>
      )
    }
    await t.render(<App />)
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      start(() => setId(2))
    })
    await act(async () => {
      showExtra()
    })
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getAllByTestId('post').map((el) => el.textContent)).toEqual([
      'post 1',
      'post 1',
    ])
    await t.settle(2, 'data')
    await waitFor(() =>
      expect(screen.getAllByTestId('post').map((el) => el.textContent)).toEqual(
        ['post 2', 'post 2'],
      ),
    )
    expect(t.calls).toEqual([1, 2])
  })
})

describe('useSuspenseQuery: cache state and request counts', () => {
  type ThunkAction = UnknownAction & {
    meta?: { arg?: { queryCacheKey?: string } }
  }

  function FetchingView({
    api,
    id,
    onRefetch,
  }: {
    api: ReturnType<typeof setup>['api']
    id: number
    onRefetch?: (refetch: () => unknown) => void
  }) {
    const result = api.endpoints.getPost.useSuspenseQuery(id)
    onRefetch?.(result.refetch)
    return (
      <div data-testid="post">
        {result.data.title}
        {result.isFetching ? ' (fetching)' : ''}
        {result.isError ? ' (error)' : ''}
      </div>
    )
  }

  test('a failed background refetch keeps the cached data and does not throw', async () => {
    const t = setup()
    let refetch!: () => unknown
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <FetchingView
            api={t.api}
            id={1}
            onRefetch={(r) => {
              refetch = r
            }}
          />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      refetch()
    })
    await t.settle(1, 'error')
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 (error)'),
    )
    expect(screen.queryByTestId('boundary')).toBeNull()
    expect(screen.queryByText('fallback')).toBeNull()
    expect(t.calls).toEqual([1, 1])
  })

  test.each([
    { failures: 2, outcome: 'data' },
    { failures: 3, outcome: 'error' },
  ])(
    'retry keeps the hook suspended until the last attempt %o',
    async ({ failures, outcome }) => {
      let attempts = 0
      const flakyQuery: BaseQueryFn<number, Post, PostError> = async (id) => {
        attempts++
        await tick(5)
        if (attempts <= failures) {
          return { error: { message: `failed ${id}` } }
        }
        return { data: { id, title: `post ${id}` } }
      }
      const api = createApi({
        baseQuery: retry(flakyQuery, {
          maxRetries: 2,
          backoff: async () => {},
        }),
        endpoints: (build) => ({
          getPost: build.query<Post, number>({ query: (id) => id }),
        }),
      })
      const store = configureStore({
        reducer: { [api.reducerPath]: api.reducer },
        middleware: (gDM) => gDM().concat(api.middleware),
      })
      function View() {
        const { data } = api.endpoints.getPost.useSuspenseQuery(1)
        return <div data-testid="post">{data.title}</div>
      }
      await act(async () => {
        render(
          <Provider store={store}>
            <ErrorBoundary>
              <Suspense fallback={<div>fallback</div>}>
                <View />
              </Suspense>
            </ErrorBoundary>
          </Provider>,
        )
      })
      expect(screen.getByText('fallback')).toBeTruthy()
      await waitFor(() => expect(screen.queryByText('fallback')).toBeNull())
      expect(attempts).toBe(3)
      if (outcome === 'data') {
        expect(screen.getByTestId('post').textContent).toBe('post 1')
      } else {
        expect(screen.getByTestId('boundary').textContent).toBe(
          'error: failed 1',
        )
      }
    },
  )

  test('a prefetched entry does not suspend', async () => {
    const t = setup()
    t.store.dispatch(t.api.util.prefetch('getPost', 1, {}))
    await t.settle(1, 'data')
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostView id={1} />
      </Suspense>,
    )
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
  })

  test('an entry filled with upsertQueryData does not suspend or fetch', async () => {
    const t = setup()
    await act(async () => {
      await t.store.dispatch(
        t.api.util.upsertQueryData('getPost', 1, { id: 1, title: 'upserted' }),
      )
    })
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostView id={1} />
      </Suspense>,
    )
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('upserted')
    expect(t.calls).toEqual([])
  })

  test('a hydrated entry does not suspend or fetch', async () => {
    const source = setup()
    source.store.dispatch(
      source.api.endpoints.getPost.initiate(1, { subscribe: false }),
    )
    await source.settle(1, 'data')
    const t = setup()
    t.store.dispatch({ type: 'hydrate', payload: source.store.getState() })
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostView id={1} />
      </Suspense>,
    )
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([])
  })

  test('tag invalidation from a mutation refetches without a fallback', async () => {
    const t = setup()
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <FetchingView api={t.api} id={1} />
      </Suspense>,
    )
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      await t.store.dispatch(t.api.endpoints.bumpPost.initiate(1))
    })
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 (fetching)'),
    )
    expect(screen.queryByText('fallback')).toBeNull()
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data', ' v2')
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 v2'),
    )
    expect(screen.queryByText('fallback')).toBeNull()
  })

  test('arg change while still suspended on the first arg shows the new arg once it settles', async () => {
    const t = setup()
    let setId!: (id: number) => void
    function App() {
      const [id, _setId] = useState(1)
      setId = _setId
      return (
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={id} />
        </Suspense>
      )
    }
    await t.render(<App />)
    expect(t.calls).toEqual([1])
    await act(async () => {
      setId(2)
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(t.calls).toEqual([1, 2])
    await t.settle(2, 'data')
    expect((await screen.findByTestId('post')).textContent).toBe('post 2')
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 2')
  })

  test('repeated suspended renders dispatch one request', async () => {
    const t = setup()
    await t.render(
      <StrictMode>
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
          <t.PostView id={1} />
          <t.PostView id={1} />
        </Suspense>
      </StrictMode>,
    )
    await act(() => tick(20))
    const queryActions = t.actions.filter(
      (a: ThunkAction) =>
        a.type.startsWith(`${t.api.reducerPath}/executeQuery/`) &&
        a.meta?.arg?.queryCacheKey === 'getPost(1)',
    )
    expect(queryActions.map((a) => a.type)).toEqual([
      `${t.api.reducerPath}/executeQuery/pending`,
    ])
    expect(t.calls).toEqual([1])
    await t.settle(1, 'data')
    expect(await screen.findAllByTestId('post')).toHaveLength(3)
  })

  test('two stores sharing one api each start their own request', async () => {
    const t = setup()
    const other = configureStore({
      reducer: {
        [t.api.reducerPath]: t.api.reducer as Reducer<
          ReturnType<typeof t.api.reducer>
        >,
      },
      middleware: (gDM) => gDM().concat(t.api.middleware),
    })
    await act(async () => {
      render(
        <>
          <Provider store={t.store}>
            <Suspense fallback={<div>fallback</div>}>
              <t.PostView id={1} />
            </Suspense>
          </Provider>
          <Provider store={other}>
            <Suspense fallback={<div>fallback</div>}>
              <t.PostView id={1} />
            </Suspense>
          </Provider>
        </>,
      )
    })
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data')
    expect(
      (await screen.findAllByTestId('post')).map((el) => el.textContent),
    ).toEqual(['post 1', 'post 1'])
  })

  test('resetApiState after data is shown suspends again, then shows the new data', async () => {
    const t = setup()
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle(1, 'data')
    await screen.findByTestId('post')
    await act(async () => {
      t.store.dispatch(t.api.util.resetApiState())
    })
    await act(() => tick(20))
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data', ' v2')
    await waitFor(() =>
      expect(screen.getByTestId('post').textContent).toBe('post 1 v2'),
    )
    expect(screen.queryByTestId('boundary')).toBeNull()
  })

  test('the error boundary receives the serialized RTK Query error, not an Error instance', async () => {
    const t = setup()
    let caught: unknown
    class CaptureBoundary extends Component<
      { children: ReactNode },
      { failed: boolean }
    > {
      override state = { failed: false }
      static getDerivedStateFromError(error: unknown) {
        caught = error
        return { failed: true }
      }
      override render() {
        return this.state.failed ? (
          <div data-testid="boundary" />
        ) : (
          this.props.children
        )
      }
    }
    await t.render(
      <CaptureBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <t.PostView id={1} />
        </Suspense>
      </CaptureBoundary>,
    )
    await t.settle(1, 'error')
    await screen.findByTestId('boundary')
    expect(caught).not.toBeInstanceOf(Error)
    expect(caught).toEqual({ message: 'failed 1' })
    expect(caught).toEqual(t.getEntry(1).error)
  })

  test('selectFromResult is ignored with a dev warning', async () => {
    const t = setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // Not in the option types; a JS caller or a cast can still pass it.
    const options = { retainFor: 30, selectFromResult: () => ({}) }
    function View() {
      const result = t.api.endpoints.getPost.useSuspenseQuery(1, options)
      return <div data-testid="post">{result.data.title}</div>
    }
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <View />
          <View />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle(1, 'data')
    await waitFor(() =>
      expect(screen.getAllByTestId('post').map((el) => el.textContent)).toEqual(
        ['post 1', 'post 1'],
      ),
    )
    expect(screen.queryByTestId('boundary')).toBeNull()
    const suspenseWarnings = warn.mock.calls.filter(([message]) =>
      String(message).includes('selectFromResult'),
    )
    expect(suspenseWarnings).toHaveLength(1)
    warn.mockRestore()
  })
})

describe('useSuspenseQuery: waterfalls', () => {
  function setupTwoPosts() {
    const t = setup()
    function TwoPosts() {
      const first = t.api.endpoints.getPost.useSuspenseQuery(1)
      const second = t.api.endpoints.getPost.useSuspenseQuery(2)
      return (
        <div data-testid="posts">
          {first.data.title} + {second.data.title}
        </div>
      )
    }
    return { ...t, TwoPosts }
  }

  test('two Suspense hooks in one component fetch one after the other', async () => {
    const t = setupTwoPosts()
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.TwoPosts />
      </Suspense>,
    )
    expect(t.calls).toEqual([1])
    await t.settle(1, 'data')
    expect(t.calls).toEqual([1, 2])
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle(2, 'data')
    expect((await screen.findByTestId('posts')).textContent).toBe(
      'post 1 + post 2',
    )
  })

  test('prefetching both args before rendering starts both requests at once', async () => {
    const t = setupTwoPosts()
    t.store.dispatch(t.api.util.prefetch('getPost', 1, {}))
    t.store.dispatch(t.api.util.prefetch('getPost', 2, {}))
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.TwoPosts />
      </Suspense>,
    )
    expect(t.calls).toEqual([1, 2])
    await t.settle(1, 'data')
    await t.settle(2, 'data')
    expect((await screen.findByTestId('posts')).textContent).toBe(
      'post 1 + post 2',
    )
    expect(t.calls).toEqual([1, 2])
  })

  test('sibling components in one boundary start both requests before either settles', async () => {
    const t = setup()
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostView id={1} />
        <t.PostView id={2} />
      </Suspense>,
    )
    expect(t.calls).toEqual([1, 2])
    await t.settle(1, 'data')
    await t.settle(2, 'data')
    expect(
      (await screen.findAllByTestId('post')).map((el) => el.textContent),
    ).toEqual(['post 1', 'post 2'])
  })
})
describe('useSuspenseInfiniteQuery', () => {
  test('first load suspends, then shows the first page; fetching the next page does not suspend', async () => {
    const t = setup()
    let fetchNextPage!: () => unknown
    function FeedView() {
      const result = t.api.useSuspenseGetFeedInfiniteQuery('a')
      fetchNextPage = result.fetchNextPage
      return (
        <div data-testid="feed">
          {result.data.pages.map((page) => page[0].title).join(',')}
          {result.isFetching ? ' (fetching)' : ''}
        </div>
      )
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <FeedView />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('a:0', 'data')
    expect((await screen.findByTestId('feed')).textContent).toBe('item a:0')
    await act(async () => {
      fetchNextPage()
    })
    await waitFor(() =>
      expect(screen.getByTestId('feed').textContent).toBe(
        'item a:0 (fetching)',
      ),
    )
    expect(screen.queryByText('fallback')).toBeNull()
    await t.settle('a:1', 'data')
    await waitFor(() =>
      expect(screen.getByTestId('feed').textContent).toBe('item a:0,item a:1'),
    )
    expect(t.calls).toEqual(['a:0', 'a:1'])
  })

  test('error goes to the boundary and resetQueryError retries', async () => {
    const t = setup()
    function FeedView() {
      const { data } = t.api.endpoints.getFeed.useSuspenseInfiniteQuery('a')
      return <div data-testid="feed">{data.pages.length}</div>
    }
    await t.render(
      <ErrorBoundary
        onReset={() => {
          t.store.dispatch(t.api.util.resetQueryError('getFeed', 'a'))
        }}
      >
        <Suspense fallback={<div>fallback</div>}>
          <FeedView />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle('a:0', 'error')
    expect((await screen.findByTestId('boundary')).textContent).toBe(
      'error: failed a:0',
    )
    await act(async () => {
      fireEvent.click(screen.getByText('reset'))
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('a:0', 'data')
    expect((await screen.findByTestId('feed')).textContent).toBe('1')
    expect(t.calls).toEqual(['a:0', 'a:0'])
  })

  test('a failed fetchNextPage keeps the loaded pages and does not throw', async () => {
    const t = setup()
    let fetchNextPage!: () => unknown
    function FeedView() {
      const result = t.api.endpoints.getFeed.useSuspenseInfiniteQuery('a')
      fetchNextPage = result.fetchNextPage
      return (
        <div data-testid="feed">
          {result.data.pages.map((page) => page[0].title).join(',')}
          {result.isError ? ' (error)' : ''}
        </div>
      )
    }
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <FeedView />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle('a:0', 'data')
    await screen.findByTestId('feed')
    await act(async () => {
      fetchNextPage()
    })
    await t.settle('a:1', 'error')
    await waitFor(() =>
      expect(screen.getByTestId('feed').textContent).toBe('item a:0 (error)'),
    )
    expect(screen.queryByTestId('boundary')).toBeNull()
    expect(screen.queryByText('fallback')).toBeNull()
  })

  test('arg change without a transition shows the fallback, then the new first page', async () => {
    const t = setup()
    let setArg!: (arg: string) => void
    function FeedView({ arg }: { arg: string }) {
      const { data } = t.api.endpoints.getFeed.useSuspenseInfiniteQuery(arg)
      return (
        <div data-testid="feed">
          {data.pages.map((page) => page[0].title).join(',')}
        </div>
      )
    }
    function App() {
      const [arg, _setArg] = useState('a')
      setArg = _setArg
      return (
        <Suspense fallback={<div>fallback</div>}>
          <FeedView arg={arg} />
        </Suspense>
      )
    }
    await t.render(<App />)
    await t.settle('a:0', 'data')
    await screen.findByTestId('feed')
    await act(async () => {
      setArg('b')
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('b:0', 'data')
    expect((await screen.findByTestId('feed')).textContent).toBe('item b:0')
    expect(t.calls).toEqual(['a:0', 'b:0'])
  })

  test('initialPageParam from the hook options is used for the first request', async () => {
    const t = setup()
    function FeedView() {
      const { data } = t.api.endpoints.getFeed.useSuspenseInfiniteQuery('a', {
        initialPageParam: 5,
      })
      return <div data-testid="feed">{data.pageParams.join(',')}</div>
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <FeedView />
      </Suspense>,
    )
    expect(t.calls).toEqual(['a:5'])
    await t.settle('a:5', 'data')
    expect((await screen.findByTestId('feed')).textContent).toBe('5')
  })

  test('refetch refetches every loaded page without a fallback', async () => {
    const t = setup()
    let fetchNextPage!: () => unknown
    let refetch!: () => unknown
    function FeedView() {
      const result = t.api.endpoints.getFeed.useSuspenseInfiniteQuery('a')
      fetchNextPage = result.fetchNextPage
      refetch = result.refetch
      return (
        <div data-testid="feed">
          {result.data.pages.map((page) => page[0].title).join(',')}
        </div>
      )
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <FeedView />
      </Suspense>,
    )
    await t.settle('a:0', 'data')
    await screen.findByTestId('feed')
    await act(async () => {
      fetchNextPage()
    })
    await t.settle('a:1', 'data')
    await waitFor(() =>
      expect(screen.getByTestId('feed').textContent).toBe('item a:0,item a:1'),
    )
    await act(async () => {
      refetch()
    })
    await t.settle('a:0', 'data', ' v2')
    expect(screen.queryByText('fallback')).toBeNull()
    await t.settle('a:1', 'data', ' v2')
    await waitFor(() =>
      expect(screen.getByTestId('feed').textContent).toBe(
        'item a:0 v2,item a:1 v2',
      ),
    )
    expect(screen.queryByText('fallback')).toBeNull()
    expect(t.calls).toEqual(['a:0', 'a:1', 'a:0', 'a:1'])
  })
})

describe('useSuspenseQuery: settled entries and deferred args', () => {
  test('an entry that settles with undefined data reaches the error boundary', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let calls = 0
    const api = createApi({
      baseQuery: fakeBaseQuery<PostError>(),
      endpoints: (build) => ({
        getNothing: build.query<string, void>({
          queryFn: async () => {
            calls++
            await tick(5)
            return { data: undefined as unknown as string }
          },
        }),
      }),
    })
    const store = configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (gDM) => gDM().concat(api.middleware),
    })
    let caught: unknown
    class CaptureBoundary extends Component<
      { children: ReactNode },
      { failed: boolean }
    > {
      override state = { failed: false }
      static getDerivedStateFromError(error: unknown) {
        caught = error
        return { failed: true }
      }
      override render() {
        return this.state.failed ? (
          <div data-testid="boundary" />
        ) : (
          this.props.children
        )
      }
    }
    function View() {
      const { data } = api.endpoints.getNothing.useSuspenseQuery()
      return <div data-testid="value">{data}</div>
    }
    await act(async () => {
      render(
        <Provider store={store}>
          <CaptureBoundary>
            <Suspense fallback={<div>fallback</div>}>
              <View />
            </Suspense>
          </CaptureBoundary>
        </Provider>,
      )
    })
    await screen.findByTestId('boundary')
    expect(caught).toBeInstanceOf(SuspenseResolvedWithoutDataError)
    expect(calls).toBe(1)
    consoleError.mockRestore()
  })

  test('without deferArg, an arg change renders once and schedules no deferred render', async () => {
    const t = setup()
    await act(async () => {
      await t.store.dispatch(
        t.api.util.upsertQueryData('getPost', 1, { id: 1, title: 'post 1' }),
      )
      await t.store.dispatch(
        t.api.util.upsertQueryData('getPost', 2, { id: 2, title: 'post 2' }),
      )
    })
    let renders = 0
    function View({ id }: { id: number }) {
      renders++
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(id)
      return <div data-testid="post">{data.title}</div>
    }
    function Parent() {
      const [id, setId] = useState(1)
      return (
        <>
          <button onClick={() => setId(2)}>next</button>
          <View id={id} />
        </>
      )
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <Parent />
      </Suspense>,
    )
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    const before = renders
    await act(async () => {
      fireEvent.click(screen.getByText('next'))
    })
    await act(() => tick(5))
    expect(screen.getByTestId('post').textContent).toBe('post 2')
    expect(renders - before).toBe(1)
  })

  test('turning deferArg on after mount keeps using the current arg', async () => {
    const t = setup()
    await act(async () => {
      await t.store.dispatch(
        t.api.util.upsertQueryData('getPost', 1, { id: 1, title: 'post 1' }),
      )
    })
    function View({ deferArg }: { deferArg: boolean }) {
      const { data } = t.api.endpoints.getPost.useSuspenseQuery(1, { deferArg })
      return <div data-testid="post">{data.title}</div>
    }
    function Parent() {
      const [deferArg, setDeferArg] = useState(false)
      return (
        <>
          <button onClick={() => setDeferArg(true)}>defer</button>
          <View deferArg={deferArg} />
        </>
      )
    }
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <Parent />
      </Suspense>,
    )
    await act(async () => {
      fireEvent.click(screen.getByText('defer'))
    })
    await act(() => tick(5))
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([])
  })
})
