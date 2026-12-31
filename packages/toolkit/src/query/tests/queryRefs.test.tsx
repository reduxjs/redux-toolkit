import type { SubscriptionSelectors } from '@internal/query/core/buildMiddleware/types'
import type { Middleware, UnknownAction } from '@reduxjs/toolkit'
import { configureStore } from '@reduxjs/toolkit'
import type { QueryRef, TypedQueryRef } from '@reduxjs/toolkit/query/react'
import {
  buildCreateApi,
  coreModule,
  createApi,
  fakeBaseQuery,
  reactHooksModule,
  skipToken,
  useReadQuery,
} from '@reduxjs/toolkit/query/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType, ReactNode } from 'react'
import * as React from 'react'
import { Component, createContext, StrictMode, Suspense, useState } from 'react'
import type { ReactReduxContextValue } from 'react-redux'
import {
  createDispatchHook,
  createSelectorHook,
  createStoreHook,
  Provider,
} from 'react-redux'

interface Post {
  id: number
  title: string
}
interface PostError {
  message: string
}

const tick = (ms = 0) =>
  vi.isFakeTimers()
    ? vi.advanceTimersByTimeAsync(ms)
    : new Promise((r) => setTimeout(r, ms))

// React 18 has no `Activity`
const Activity = (
  React as unknown as {
    Activity: ComponentType<{
      mode: 'visible' | 'hidden'
      children: ReactNode
    }>
  }
).Activity

function setup({
  keepUnusedDataFor = 60,
}: { keepUnusedDataFor?: number } = {}) {
  const calls: number[] = []
  type Waiter = {
    key: number
    settle: (v: { data: Post } | { error: PostError }) => void
  }
  let waiters: Waiter[] = []

  const api = createApi({
    baseQuery: fakeBaseQuery<PostError>(),
    keepUnusedDataFor,
    tagTypes: ['Post'],
    endpoints: (build) => ({
      getPost: build.query<Post, number>({
        queryFn: (id) =>
          new Promise((settle) => {
            calls.push(id)
            waiters.push({ key: id, settle })
          }),
        providesTags: (_result, _error, id) => [{ type: 'Post', id }],
      }),
      getPage: build.query<Post, { page: number }>({
        queryFn: ({ page }) =>
          new Promise((settle) => {
            calls.push(page)
            waiters.push({ key: page, settle })
          }),
        serializeQueryArgs: ({ endpointName }) => endpointName,
        forceRefetch: ({ currentArg, previousArg }) =>
          currentArg !== previousArg,
      }),
      getDraft: build.query<Post, number>({
        queryFn: (id) => ({ data: { id, title: `draft ${id}` } }),
      }),
      bumpPost: build.mutation<null, number>({
        queryFn: () => ({ data: null }),
        invalidatesTags: (_result, _error, id) => [{ type: 'Post', id }],
      }),
    }),
  })

  const actions: UnknownAction[] = []
  const logger: Middleware = () => (next) => (action) => {
    if (typeof action === 'object') actions.push(action as UnknownAction)
    return next(action)
  }
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (gDM) => gDM().prepend(logger).concat(api.middleware),
    enhancers: (gDE) => gDE({ autoBatch: { type: 'tick' } }),
  })

  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  )

  const getEntry = (id: number) =>
    api.endpoints.getPost.select(id)(store.getState())

  const subscriptionCount = (id: number) => {
    const selectors = store.dispatch(
      api.internalActions.internal_getRTKQSubscriptions(),
    ) as unknown as SubscriptionSelectors
    return selectors.getSubscriptionCount(`getPost(${id})`)
  }

  const settle = async (key: number, mode: 'data' | 'error', suffix = '') => {
    let count = 0
    await act(async () => {
      await tick(5)
      const matching = waiters.filter((w) => w.key === key)
      waiters = waiters.filter((w) => w.key !== key)
      for (const w of matching) {
        w.settle(
          mode === 'error'
            ? { error: { message: `failed ${key}` } }
            : { data: { id: key, title: `post ${key}${suffix}` } },
        )
      }
      count = matching.length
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

  let renders = 0
  function PostReader({ queryRef }: { queryRef: QueryRef<any> }) {
    renders++
    const { data, isFetching } = useReadQuery(
      queryRef as TypedQueryRef<Post, number>,
    )
    return (
      <div data-testid="post">
        {data.title}
        {isFetching ? ' (fetching)' : ''}
      </div>
    )
  }

  return {
    api,
    store,
    actions,
    calls,
    settle,
    render: renderAsync,
    getEntry,
    subscriptionCount,
    PostReader,
    readerRenders: () => renders,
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

beforeEach(() => {
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  consoleErrorSpy.mockRestore()
})

describe('useStartQuery + useReadQuery', () => {
  function makeParent(
    t: ReturnType<typeof setup>,
    { onReset }: { onReset?: () => void } = {},
  ) {
    let refetch!: () => void
    const refs: (QueryRef<any> | undefined)[] = []
    function Parent({ id }: { id: number | typeof skipToken }) {
      const [queryRef, subscription] = t.api.endpoints.getPost.useStartQuery(id)
      refetch = subscription.refetch
      refs.push(queryRef)
      return (
        <ErrorBoundary onReset={onReset}>
          <Suspense fallback={<div>fallback</div>}>
            {queryRef ? (
              <t.PostReader queryRef={queryRef} />
            ) : (
              <div>skipped</div>
            )}
          </Suspense>
        </ErrorBoundary>
      )
    }
    return { Parent, refetch: () => refetch(), refs }
  }

  test('the parent starts the request; the reader suspends, then shows data', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent id={1} />)
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(t.calls).toEqual([1])
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
    // One subscription from the parent, one from the reader.
    expect(t.subscriptionCount(1)).toBe(2)
  })

  test('the ref keeps its identity across parent re-renders', async () => {
    const t = setup()
    const { Parent, refs } = makeParent(t)
    const { rerender } = await t.render(<Parent id={1} />)
    await t.settle(1, 'data')
    await act(async () => {
      rerender(<Parent id={1} />)
    })
    expect(refs.length).toBeGreaterThan(1)
    expect(new Set(refs).size).toBe(1)
  })

  test('StrictMode starts one request', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(
      <StrictMode>
        <Parent id={1} />
      </StrictMode>,
    )
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
  })

  test('an arg change gives a new ref and the reader suspends on it', async () => {
    const t = setup()
    const { Parent, refs } = makeParent(t)
    const { rerender } = await t.render(<Parent id={1} />)
    await t.settle(1, 'data')
    await act(async () => {
      rerender(<Parent id={2} />)
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(refs.at(-1)).not.toBe(refs[0])
    await t.settle(2, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 2')
    expect(t.calls).toEqual([1, 2])
  })

  test('refetch from the parent keeps the reader showing data, then shows the new data', async () => {
    const t = setup()
    const { Parent, refetch } = makeParent(t)
    await t.render(<Parent id={1} />)
    await t.settle(1, 'data')
    await act(async () => {
      refetch()
    })
    expect(screen.queryByText('fallback')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('post 1 (fetching)')
    await t.settle(1, 'data', ' v2')
    expect(screen.getByTestId('post').textContent).toBe('post 1 v2')
    expect(t.calls).toEqual([1, 1])
  })

  test('tag invalidation refetches and the reader shows the new data without a fallback', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent id={1} />)
    await t.settle(1, 'data')
    await act(async () => {
      await t.store.dispatch(t.api.endpoints.bumpPost.initiate(1))
    })
    await act(() => tick(5))
    expect(screen.queryByText('fallback')).toBeNull()
    await t.settle(1, 'data', ' v2')
    expect(screen.getByTestId('post').textContent).toBe('post 1 v2')
  })

  test('skipToken gives an undefined ref and starts no request', async () => {
    const t = setup()
    const { Parent, refs } = makeParent(t)
    await t.render(<Parent id={skipToken} />)
    expect(screen.getByText('skipped')).toBeTruthy()
    expect(refs.at(-1)).toBeUndefined()
    expect(t.calls).toEqual([])
  })

  test('the error goes to the boundary; a plain reset throws it again without a request', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent id={1} />)
    await t.settle(1, 'error')
    expect(screen.getByTestId('boundary').textContent).toBe('error: failed 1')
    await act(async () => {
      fireEvent.click(screen.getByText('reset'))
    })
    await act(() => tick(10))
    expect(screen.getByTestId('boundary').textContent).toBe('error: failed 1')
    expect(t.calls).toEqual([1])
  })

  test('a boundary above the parent: resetting it remounts the parent, which retries', async () => {
    const t = setup()
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>outer fallback</div>}>
          <ParentThatThrows />
        </Suspense>
      </ErrorBoundary>,
    )
    function ParentThatThrows() {
      const [queryRef] = t.api.endpoints.getPost.useStartQuery(1)
      return (
        <Suspense fallback={<div>fallback</div>}>
          <t.PostReader queryRef={queryRef} />
        </Suspense>
      )
    }
    await t.settle(1, 'error')
    expect(screen.getByTestId('boundary').textContent).toBe('error: failed 1')
    await act(async () => {
      fireEvent.click(screen.getByText('reset'))
    })
    // `startQuery` on mount dispatches `initiate`, and RTK Query refetches an
    // errored entry that has no data.
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
  })

  test('resetting the boundary with api.util.resetQueryError suspends again, then shows data', async () => {
    const t = setup()
    const { Parent } = makeParent(t, {
      onReset: () => {
        t.store.dispatch(t.api.util.resetQueryError('getPost', 1))
      },
    })
    await t.render(<Parent id={1} />)
    await t.settle(1, 'error')
    expect(screen.getByTestId('boundary')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByText('reset'))
    })
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
  })

  test('a failed refetch keeps the data in the reader and does not throw', async () => {
    const t = setup()
    const { Parent, refetch } = makeParent(t)
    let lastResult: { isError: boolean; error?: unknown } | undefined
    function ErrorProbe({ queryRef }: { queryRef: QueryRef<any> }) {
      lastResult = useReadQuery(queryRef as TypedQueryRef<Post, number>)
      return null
    }
    function ParentWithProbe() {
      const [queryRef] = t.api.endpoints.getPost.useStartQuery(1)
      return (
        <Suspense fallback={null}>
          <ErrorProbe queryRef={queryRef} />
        </Suspense>
      )
    }
    await t.render(
      <>
        <Parent id={1} />
        <ParentWithProbe />
      </>,
    )
    await t.settle(1, 'data')
    await act(async () => {
      refetch()
    })
    await t.settle(1, 'error')
    expect(screen.queryByTestId('boundary')).toBeNull()
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(lastResult).toMatchObject({
      isError: true,
      error: { message: 'failed 1' },
    })
  })

  test('resetQueryError does not refetch an entry that has data', async () => {
    const t = setup()
    const { Parent } = makeParent(t)
    await t.render(<Parent id={1} />)
    await t.settle(1, 'data')
    await act(async () => {
      await t.store.dispatch(t.api.util.resetQueryError('getPost', 1))
    })
    expect(t.calls).toEqual([1])
  })

  test('an endpoint with forceRefetch refetches from the start hook, but not from resetQueryError or a mounting reader', async () => {
    const t = setup()
    t.api.enhanceEndpoints({
      endpoints: { getPost: { forceRefetch: () => true } },
    })
    const queryRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    await t.settle(1, 'data')
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostReader queryRef={queryRef} />
      </Suspense>,
    )
    expect(t.calls).toEqual([1])
    await act(async () => {
      t.store.dispatch(t.api.util.resetQueryError('getPost', 1))
    })
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
    cleanup()

    const { Parent } = makeParent(t)
    await t.render(<Parent id={1} />)
    expect(t.calls).toEqual([1, 1])
  })

  test('the start hook retries a failure that useSuspenseQuery threw', async () => {
    const t = setup()
    function SuspensePost() {
      return <>{t.api.endpoints.getPost.useSuspenseQuery(1).data.title}</>
    }
    await t.render(
      <ErrorBoundary>
        <Suspense fallback={<div>fallback</div>}>
          <SuspensePost />
        </Suspense>
      </ErrorBoundary>,
    )
    await t.settle(1, 'error')
    expect(screen.getByTestId('boundary')).toBeTruthy()
    cleanup()
    const { Parent } = makeParent(t)
    await t.render(<Parent id={1} />)
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
  })

  test('refetchOnMountOrArgChange refetches a result left by a render that never committed', async () => {
    vi.useFakeTimers()
    const t = setup()
    function Suspends(): ReactNode {
      throw new Promise(() => {})
    }
    function RefetchingParent({ abandon }: { abandon: boolean }) {
      const [queryRef] = t.api.endpoints.getPost.useStartQuery(1, {
        refetchOnMountOrArgChange: true,
      })
      return abandon ? <Suspends /> : <t.PostReader queryRef={queryRef} />
    }
    const view = (abandon: boolean) => (
      <Suspense fallback={<div>fallback</div>}>
        <RefetchingParent abandon={abandon} />
      </Suspense>
    )
    const { unmount } = await t.render(view(true))
    unmount()
    await t.settle(1, 'data')
    await tick(10_000)
    await t.render(view(false))
    expect(screen.getByTestId('post').textContent).toContain('post 1')
    expect(t.calls).toEqual([1, 1])
  })

  test('the entry stays while the parent is mounted, even without a reader', async () => {
    vi.useFakeTimers()
    const t = setup({ keepUnusedDataFor: 0.05 })
    function ParentOnly() {
      t.api.endpoints.getPost.useStartQuery(1, { retainFor: 0.1 })
      return null
    }
    const { unmount } = await t.render(<ParentOnly />)
    await t.settle(1, 'data')
    // Past the one second minimum for `retainFor`.
    await act(() => tick(1200))
    expect(t.getEntry(1).isSuccess).toBe(true)
    expect(t.subscriptionCount(1)).toBe(1)
    unmount()
    await act(() => tick(1200))
    expect(t.getEntry(1).isUninitialized).toBe(true)
  })

  test('an abandoned render: the entry is kept for retainFor after settling, then removed', async () => {
    vi.useFakeTimers()
    const t = setup({ keepUnusedDataFor: 0.05 })
    function Suspends(): ReactNode {
      throw new Promise(() => {})
    }
    function AbandonedParent() {
      t.api.endpoints.getPost.useStartQuery(1, { retainFor: 0.1 })
      return <Suspends />
    }
    // No boundary inside: the parent suspends too and never commits.
    const { unmount } = await t.render(
      <Suspense fallback={<div>outer</div>}>
        <AbandonedParent />
      </Suspense>,
    )
    expect(t.calls).toEqual([1])
    expect(t.subscriptionCount(1)).toBe(0)
    unmount()
    await t.settle(1, 'data')
    expect(t.getEntry(1).isSuccess).toBe(true)
    // retainFor values under one second are raised to one second.
    await act(() => tick(500))
    expect(t.getEntry(1).isSuccess).toBe(true)
    await act(() => tick(700))
    expect(t.getEntry(1).isUninitialized).toBe(true)
  })

  test('the reader keeps the entry after the parent re-renders with skipToken', async () => {
    const t = setup({ keepUnusedDataFor: 0.05 })
    let refFromFirstRender: QueryRef<any> | undefined
    function Parent({ id }: { id: number | typeof skipToken }) {
      const [queryRef] = t.api.endpoints.getPost.useStartQuery(id)
      refFromFirstRender ??= queryRef
      return (
        <Suspense fallback={<div>fallback</div>}>
          {refFromFirstRender && <t.PostReader queryRef={refFromFirstRender} />}
        </Suspense>
      )
    }
    const { rerender } = await t.render(<Parent id={1} />)
    await t.settle(1, 'data')
    await act(async () => {
      rerender(<Parent id={skipToken} />)
    })
    await act(() => tick(200))
    expect(t.subscriptionCount(1)).toBe(1)
    expect(screen.getByTestId('post').textContent).toBe('post 1')
  })
})

describe.each(['useStartQuery', 'useSuspenseQuery'] as const)(
  '%s: reusing the request its first render started',
  (hookName) => {
    function makePages(t: ReturnType<typeof setup>) {
      const { getPage } = t.api.endpoints
      function StartPage({ page }: { page: number }) {
        const [queryRef] = getPage.useStartQuery({ page })
        return <t.PostReader queryRef={queryRef} />
      }
      function SuspensePage({ page }: { page: number }) {
        const { data } = getPage.useSuspenseQuery({ page })
        return <div data-testid="post">{data.title}</div>
      }
      const Page = hookName === 'useStartQuery' ? StartPage : SuspensePage
      return (page: number) => (
        <Suspense fallback={<div>fallback</div>}>
          <Page page={page} />
        </Suspense>
      )
    }

    test('an equal arg object reuses the request', async () => {
      const t = setup()
      const view = makePages(t)
      await t.render(view(1))
      await t.settle(1, 'data')
      expect(screen.getByTestId('post').textContent).toBe('post 1')
      expect(t.calls).toEqual([1])
    })

    test('a different arg that shares the cache entry sends its own request', async () => {
      const t = setup()
      const view = makePages(t)
      const { unmount } = await t.render(view(1))
      unmount()
      await t.settle(1, 'data')
      await t.render(view(2))
      expect(t.calls).toEqual([1, 2])
      await t.settle(2, 'data')
      expect(screen.getByTestId('post').textContent).toBe('post 2')
    })

    test('an arg that changes while the first request loads sends its own request', async () => {
      const t = setup()
      const view = makePages(t)
      const { rerender } = await t.render(view(1))
      await act(async () => {
        rerender(view(2))
      })
      await t.settle(1, 'data')
      expect(t.calls).toEqual([1, 2])
      await t.settle(2, 'data')
      expect(screen.getByTestId('post').textContent).toBe('post 2')
    })

    test.runIf(Activity).each([
      ['default', false],
      ['StrictMode', true],
    ])(
      'refetchOnMountOrArgChange refetches when a hidden Activity is shown again (%s)',
      async (_, strict) => {
        vi.useFakeTimers()
        const t = setup()
        const { getPost } = t.api.endpoints
        const options = { refetchOnMountOrArgChange: true }
        function StartPost() {
          const [queryRef] = getPost.useStartQuery(1, options)
          return <t.PostReader queryRef={queryRef} />
        }
        function SuspensePost() {
          return <>{getPost.useSuspenseQuery(1, options).data.title}</>
        }
        const post =
          hookName === 'useStartQuery' ? <StartPost /> : <SuspensePost />
        const view = (mode: 'visible' | 'hidden') => {
          const ui = (
            <Suspense fallback={<div>fallback</div>}>
              <Activity mode={mode}>{post}</Activity>
            </Suspense>
          )
          return strict ? <StrictMode>{ui}</StrictMode> : ui
        }
        const { rerender } = await t.render(view('visible'))
        await t.settle(1, 'data')
        expect(t.calls).toEqual([1])
        await act(async () => {
          rerender(view('hidden'))
        })
        await act(() => tick(10_000))
        expect(t.calls).toEqual([1])
        await act(async () => {
          rerender(view('visible'))
        })
        expect(t.calls).toEqual([1, 1])
      },
    )
  },
)

describe('startQuery', () => {
  test('startQuery outside React starts the request; a reader suspends on it, then shows data', async () => {
    const t = setup()
    const queryRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    expect(t.calls).toEqual([1])
    expect(queryRef.endpointName).toBe('getPost')
    expect(queryRef.queryCacheKey).toBe('getPost(1)')
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostReader queryRef={queryRef} />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
    expect(t.subscriptionCount(1)).toBe(1)
  })

  test('reading a ref whose data already loaded does not suspend', async () => {
    const t = setup()
    const queryRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    await t.settle(1, 'data')
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostReader queryRef={queryRef} />
      </Suspense>,
    )
    expect(screen.getByTestId('post').textContent).toBe('post 1')
  })

  test('a ref that is never read is removed retainFor seconds after it settles', async () => {
    vi.useFakeTimers()
    const t = setup({ keepUnusedDataFor: 0.05 })
    t.store.dispatch(t.api.endpoints.getPost.startQuery(1, { retainFor: 0.1 }))
    await t.settle(1, 'data')
    expect(t.getEntry(1).isSuccess).toBe(true)
    await act(() => tick(500))
    expect(t.getEntry(1).isSuccess).toBe(true)
    await act(() => tick(700))
    expect(t.getEntry(1).isUninitialized).toBe(true)
  })

  test('starting the same arg twice starts one request', async () => {
    const t = setup()
    const first = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    const second = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    expect(t.calls).toEqual([1])
    expect(first).not.toBe(second)
    expect(first.queryCacheKey).toBe(second.queryCacheKey)
  })

  test('a ref read after its entry was removed starts a new request', async () => {
    vi.useFakeTimers()
    const t = setup({ keepUnusedDataFor: 0.05 })
    const queryRef = t.store.dispatch(
      t.api.endpoints.getPost.startQuery(1, { retainFor: 0.1 }),
    )
    await t.settle(1, 'data')
    await act(() => tick(1200))
    expect(t.getEntry(1).isUninitialized).toBe(true)
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostReader queryRef={queryRef} />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(t.calls).toEqual([1, 1])
    await t.settle(1, 'data', ' again')
    expect(screen.getByTestId('post').textContent).toBe('post 1 again')
  })

  test('useReadQuery throws for a value that is not a query ref', async () => {
    const t = setup()
    await t.render(
      <ErrorBoundary>
        <t.PostReader queryRef={{} as QueryRef<any>} />
      </ErrorBoundary>,
    )
    expect(screen.getByTestId('boundary').textContent).toMatch(
      /expects a query ref/,
    )
  })

  test('a reader that receives a ref for a different endpoint throws', async () => {
    const t = setup()
    const postRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    await t.settle(1, 'data')
    const draftRef = t.store.dispatch(t.api.endpoints.getDraft.startQuery(1))
    await act(() => tick(5))
    const r = await t.render(
      <ErrorBoundary>
        <t.PostReader queryRef={postRef} />
      </ErrorBoundary>,
    )
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    await act(async () => {
      r.rerender(
        <ErrorBoundary>
          <t.PostReader queryRef={draftRef} />
        </ErrorBoundary>,
      )
    })
    expect(screen.getByTestId('boundary').textContent).toMatch(
      /different endpoint/,
    )
  })

  test('a keyed reader can switch endpoints', async () => {
    const t = setup()
    const postRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    await t.settle(1, 'data')
    const draftRef = t.store.dispatch(t.api.endpoints.getDraft.startQuery(1))
    await act(() => tick(5))
    const r = await t.render(<t.PostReader key="getPost" queryRef={postRef} />)
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    await act(async () => {
      r.rerender(<t.PostReader key="getDraft" queryRef={draftRef} />)
    })
    expect(screen.getByTestId('post').textContent).toBe('draft 1')
  })

  test('the ref is frozen', () => {
    const t = setup()
    const queryRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    expect(Object.isFrozen(queryRef)).toBe(true)
  })
})

describe('serializable refs', () => {
  test('a ref is plain data that survives a JSON round trip', async () => {
    const t = setup()
    const queryRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    const copy = JSON.parse(JSON.stringify(queryRef)) as typeof queryRef
    expect(copy).toEqual({
      $$rtkqQueryRef: 1,
      reducerPath: 'api',
      endpointName: 'getPost',
      queryCacheKey: 'getPost(1)',
      arg: 1,
    })
    await t.render(
      <Suspense fallback={<div>fallback</div>}>
        <t.PostReader queryRef={copy} />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle(1, 'data')
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(t.calls).toEqual([1])
    expect(t.subscriptionCount(1)).toBe(1)
  })

  test('the reader reads from its own store when two APIs share a reducerPath', async () => {
    const first = setup()
    const second = setup()
    const queryRef = first.store.dispatch(
      first.api.endpoints.getPost.startQuery(1),
    )
    await first.settle(1, 'data', ' from first')
    await second.render(
      <Suspense fallback={<div>fallback</div>}>
        <second.PostReader queryRef={queryRef} />
      </Suspense>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    expect(second.calls).toEqual([1])
    await second.settle(1, 'data', ' from second')
    expect(screen.getByTestId('post').textContent).toBe('post 1 from second')
    expect(second.subscriptionCount(1)).toBe(1)
  })

  test('useReadQuery throws if the store has no API middleware for the reducerPath', async () => {
    const t = setup()
    const queryRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    const otherStore = configureStore({ reducer: { other: () => 0 } })
    await act(async () => {
      render(
        <Provider store={otherStore}>
          <ErrorBoundary>
            <t.PostReader queryRef={queryRef} />
          </ErrorBoundary>
        </Provider>,
      )
    })
    expect(screen.getByTestId('boundary').textContent).toMatch(
      /no API middleware for reducerPath "api"/,
    )
  })

  test('useReadQuery throws for a reducerPath no API uses', async () => {
    const t = setup()
    const queryRef = t.store.dispatch(t.api.endpoints.getPost.startQuery(1))
    await t.render(
      <ErrorBoundary>
        <t.PostReader queryRef={{ ...queryRef, reducerPath: 'unknownApi' }} />
      </ErrorBoundary>,
    )
    expect(screen.getByTestId('boundary').textContent).toMatch(
      /no API with reducerPath "unknownApi"/,
    )
  })
})
