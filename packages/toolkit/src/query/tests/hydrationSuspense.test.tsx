import { configureStore } from '@reduxjs/toolkit'
import type { TypedQueryRef } from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  useReadQuery,
} from '@reduxjs/toolkit/query/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Component, StrictMode, Suspense, useEffect, useState } from 'react'
import { Provider } from 'react-redux'

type Side = 'server' | 'client'
type Result = { data: string } | { error: { message: string } }

class ErrorBoundary extends Component<
  { children: ReactNode; onReset: () => void },
  { error?: { message: string } }
> {
  override state: { error?: { message: string } } = {}
  static getDerivedStateFromError(error: { message: string }) {
    return { error }
  }
  override render() {
    if (!this.state.error) return this.props.children
    return (
      <>
        <div data-testid="error">{this.state.error.message}</div>
        <button
          onClick={() => {
            this.props.onReset()
            this.setState({ error: undefined })
          }}
        >
          reset
        </button>
      </>
    )
  }
}

function setup() {
  const calls: Side[] = []
  const waiting: Record<Side, ((result: Result) => void)[]> = {
    server: [],
    client: [],
  }
  const request = (extra: unknown) =>
    new Promise<Result>((resolve) => {
      const side = extra as Side
      calls.push(side)
      waiting[side].push(resolve)
    })

  const api = createApi({
    baseQuery: fakeBaseQuery<{ message: string }>(),
    endpoints: (build) => ({
      getPost: build.query<string, number>({
        queryFn: (_id, { extra }) => request(extra),
      }),
      getFeed: build.infiniteQuery<string, number, number>({
        infiniteQueryOptions: {
          initialPageParam: 0,
          getNextPageParam: (_last, _all, lastParam) => lastParam + 1,
        },
        queryFn: (_arg, { extra }) => request(extra),
      }),
    }),
  })

  const makeStore = (side: Side) =>
    configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (gDM) =>
        gDM({ thunk: { extraArgument: side } }).concat(api.middleware),
    })
  const server = makeStore('server')
  const client = makeStore('client')

  const settle = async (side: Side, result: Result) => {
    await act(async () => {
      waiting[side].splice(0).forEach((resolve) => resolve(result))
      await new Promise((r) => setTimeout(r, 10))
    })
    await act(async () => {})
  }

  let fallbacks = 0
  function Fallback() {
    fallbacks++
    return <div>fallback</div>
  }

  const boundaries = (children: ReactNode) => (
    <ErrorBoundary
      onReset={() => client.dispatch(api.util.resetQueryError('getPost', 1))}
    >
      <Suspense fallback={<Fallback />}>{children}</Suspense>
    </ErrorBoundary>
  )

  function RefReader({
    queryRef,
  }: {
    queryRef: TypedQueryRef<string, number>
  }) {
    return <div data-testid="post">{useReadQuery(queryRef).data}</div>
  }
  function RefPage() {
    const [queryRef] = api.endpoints.getPost.useStartQuery(1)
    return boundaries(<RefReader queryRef={queryRef} />)
  }
  function SuspenseReader() {
    return (
      <div data-testid="post">
        {api.endpoints.getPost.useSuspenseQuery(1).data}
      </div>
    )
  }
  const SuspensePage = () => boundaries(<SuspenseReader />)

  function FeedReader() {
    const { data } = api.endpoints.getFeed.useSuspenseInfiniteQuery(1)
    return <div data-testid="post">{data.pages.join(',')}</div>
  }
  const FeedPage = () => boundaries(<FeedReader />)

  const renderPage = async (page: ReactNode) => {
    await act(async () => {
      render(<Provider store={client}>{page}</Provider>)
    })
  }

  return {
    api,
    server,
    client,
    calls,
    settle,
    renderPage,
    pages: { RefPage, SuspensePage, FeedPage },
    fallbackCount: () => fallbacks,
  }
}

const post = () => screen.queryByTestId('post')?.textContent
const error = () => screen.queryByTestId('error')?.textContent
const redacted = 'Error redacted during dehydrate'

let consoleErrorSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  consoleErrorSpy.mockRestore()
})

describe.each([
  ['useStartQuery + useReadQuery', 'RefPage'],
  ['useSuspenseQuery', 'SuspensePage'],
] as const)('hydrating before %s renders', (_, pageName) => {
  test.each([
    ['default', false],
    ['StrictMode', true],
  ])(
    'a settled entry shows without a fallback or a client request (%s)',
    async (_, strict) => {
      const t = setup()
      const Page = t.pages[pageName]
      t.server.dispatch(t.api.endpoints.getPost.initiate(1))
      await t.settle('server', { data: 'from server' })
      t.client.dispatch(
        t.api.util.hydrate(t.server.dispatch(t.api.util.dehydrate())),
      )
      await t.renderPage(
        strict ? (
          <StrictMode>
            <Page />
          </StrictMode>
        ) : (
          <Page />
        ),
      )
      expect(post()).toBe('from server')
      expect(t.fallbackCount()).toBe(0)
      expect(t.calls).toEqual(['server'])
    },
  )

  test('a pending entry suspends on the server request', async () => {
    const t = setup()
    const Page = t.pages[pageName]
    t.server.dispatch(t.api.endpoints.getPost.initiate(1))
    t.client.dispatch(
      t.api.util.hydrate(
        t.server.dispatch(t.api.util.dehydrate({ includePending: true })),
      ),
    )
    await t.renderPage(<Page />)
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('server', { data: 'from server' })
    expect(post()).toBe('from server')
    expect(t.calls).toEqual(['server'])
  })

  test('a pending entry that fails reaches the error boundary, and resetQueryError retries', async () => {
    const t = setup()
    const Page = t.pages[pageName]
    t.server.dispatch(t.api.endpoints.getPost.initiate(1))
    t.client.dispatch(
      t.api.util.hydrate(
        t.server.dispatch(t.api.util.dehydrate({ includePending: true })),
      ),
    )
    await t.renderPage(<Page />)
    await t.settle('server', { error: { message: 'secret' } })
    expect(error()).toBe(redacted)
    expect(t.calls).toEqual(['server'])

    await act(async () => {
      fireEvent.click(screen.getByText('reset'))
    })
    await t.settle('client', { data: 'from client' })
    expect(post()).toBe('from client')
    expect(t.calls).toEqual(['server', 'client'])
  })
})

describe('hydrating a failed entry before the first render', () => {
  async function hydrateFailure() {
    const t = setup()
    t.server.dispatch(t.api.endpoints.getPost.initiate(1))
    await t.settle('server', { error: { message: 'secret' } })
    t.client.dispatch(
      t.api.util.hydrate(t.server.dispatch(t.api.util.dehydrate())),
    )
    return t
  }

  test('useSuspenseQuery throws the error without a request until resetQueryError', async () => {
    const t = await hydrateFailure()
    await t.renderPage(<t.pages.SuspensePage />)
    expect(error()).toBe(redacted)
    expect(t.calls).toEqual(['server'])

    await act(async () => {
      fireEvent.click(screen.getByText('reset'))
    })
    await t.settle('client', { data: 'from client' })
    expect(post()).toBe('from client')
    expect(t.calls).toEqual(['server', 'client'])
  })

  test('useStartQuery retries the request when it mounts', async () => {
    const t = await hydrateFailure()
    await t.renderPage(<t.pages.RefPage />)
    expect(error()).toBeUndefined()
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('client', { data: 'from client' })
    expect(post()).toBe('from client')
    expect(t.calls).toEqual(['server', 'client'])
  })
})

describe.each([
  ['useStartQuery + useReadQuery', 'RefPage'],
  ['useSuspenseQuery', 'SuspensePage'],
] as const)('hydrating after %s renders', (_, pageName) => {
  test('a settled entry is skipped while the client request runs', async () => {
    const t = setup()
    const Page = t.pages[pageName]
    t.server.dispatch(t.api.endpoints.getPost.initiate(1))
    await t.settle('server', { data: 'from server' })
    const payload = t.server.dispatch(t.api.util.dehydrate())
    function LateHydration({ children }: { children: ReactNode }) {
      useEffect(() => {
        t.client.dispatch(t.api.util.hydrate(payload))
      }, [])
      return children
    }
    await t.renderPage(
      <LateHydration>
        <Page />
      </LateHydration>,
    )
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('client', { data: 'from client' })
    expect(post()).toBe('from client')
    expect(t.calls).toEqual(['server', 'client'])
  })

  test('a pending entry is skipped, even if the server request settles first', async () => {
    const t = setup()
    const Page = t.pages[pageName]
    t.server.dispatch(t.api.endpoints.getPost.initiate(1))
    await t.renderPage(<Page />)
    await act(async () => {
      t.client.dispatch(
        t.api.util.hydrate(
          t.server.dispatch(t.api.util.dehydrate({ includePending: true })),
        ),
      )
    })
    await t.settle('server', { data: 'from server' })
    expect(screen.getByText('fallback')).toBeTruthy()
    await t.settle('client', { data: 'from client' })
    expect(post()).toBe('from client')
    expect(t.calls).toEqual(['server', 'client'])
  })

  test('hydrating while a parent renders is early enough', async () => {
    const t = setup()
    const Page = t.pages[pageName]
    t.server.dispatch(t.api.endpoints.getPost.initiate(1))
    await t.settle('server', { data: 'from server' })
    const payload = t.server.dispatch(t.api.util.dehydrate())
    function RenderHydration({ children }: { children: ReactNode }) {
      useState(() => t.client.dispatch(t.api.util.hydrate(payload)))
      return children
    }
    await t.renderPage(
      <RenderHydration>
        <Page />
      </RenderHydration>,
    )
    expect(post()).toBe('from server')
    expect(t.calls).toEqual(['server'])
  })
})

test('hydrated infinite query entries show without a client request', async () => {
  for (const includePending of [false, true]) {
    const t = setup()
    t.server.dispatch(t.api.endpoints.getFeed.initiate(1))
    if (!includePending) await t.settle('server', { data: 'server page' })
    t.client.dispatch(
      t.api.util.hydrate(
        t.server.dispatch(t.api.util.dehydrate({ includePending })),
      ),
    )
    await t.renderPage(<t.pages.FeedPage />)
    if (includePending) await t.settle('server', { data: 'server page' })
    expect(post()).toBe('server page')
    expect(t.calls).toEqual(['server'])
    cleanup()
  }
})
