import { configureStore } from '@reduxjs/toolkit'
import type {
  TypedInfiniteQueryRef,
  TypedQueryRef,
} from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  useReadQuery,
  dehydrate,
  hydrate,
} from '@reduxjs/toolkit/query/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Component, StrictMode, Suspense, useEffect, useState } from 'react'
import { renderToString } from 'react-dom/server'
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

  const boundaries = (
    children: ReactNode,
    endpointName: 'getPost' | 'getFeed' = 'getPost',
  ) => (
    <ErrorBoundary
      onReset={() =>
        endpointName === 'getPost'
          ? client.dispatch(api.util.resetQueryError('getPost', 1))
          : client.dispatch(api.util.resetQueryError('getFeed', 1))
      }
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
  const FeedPage = () => boundaries(<FeedReader />, 'getFeed')

  function FeedRefReader({
    queryRef,
  }: {
    queryRef: TypedInfiniteQueryRef<string, number, number>
  }) {
    return (
      <div data-testid="post">
        {useReadQuery(queryRef).data.pages.join(',')}
      </div>
    )
  }
  function FeedRefPage() {
    const [queryRef] = api.endpoints.getFeed.useStartInfiniteQuery(1)
    return boundaries(<FeedRefReader queryRef={queryRef} />, 'getFeed')
  }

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
    pages: { RefPage, SuspensePage, FeedPage, FeedRefPage },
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
      t.client.dispatch(hydrate(t.api, t.server.dispatch(dehydrate(t.api))))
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
      hydrate(
        t.api,
        t.server.dispatch(dehydrate(t.api, { includePending: true })),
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
      hydrate(
        t.api,
        t.server.dispatch(dehydrate(t.api, { includePending: true })),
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

describe.each([
  ['useStartQuery + useReadQuery', 'RefPage', 'getPost'],
  ['useSuspenseQuery', 'SuspensePage', 'getPost'],
  ['useStartInfiniteQuery + useReadQuery', 'FeedRefPage', 'getFeed'],
  ['useSuspenseInfiniteQuery', 'FeedPage', 'getFeed'],
] as const)(
  'hydrating a failed entry before %s renders',
  (_, pageName, endpointName) => {
    async function hydrateFailure() {
      const t = setup()
      if (endpointName === 'getPost') {
        t.server.dispatch(t.api.endpoints.getPost.initiate(1))
      } else {
        t.server.dispatch(t.api.endpoints.getFeed.initiate(1))
      }
      await t.settle('server', { error: { message: 'secret' } })
      t.client.dispatch(hydrate(t.api, t.server.dispatch(dehydrate(t.api))))
      return t
    }

    test.each([
      ['default', false],
      ['StrictMode', true],
    ])(
      'shows the error without a request until resetQueryError (%s)',
      async (_, strict) => {
        const t = await hydrateFailure()
        const Page = t.pages[pageName]
        await t.renderPage(
          strict ? (
            <StrictMode>
              <Page />
            </StrictMode>
          ) : (
            <Page />
          ),
        )
        expect(error()).toBe(redacted)
        expect(t.calls).toEqual(['server'])

        await act(async () => {
          fireEvent.click(screen.getByText('reset'))
        })
        await t.settle('client', { data: 'from client' })
        expect(post()).toBe('from client')
        expect(t.calls).toEqual(['server', 'client'])
      },
    )

    test('a server render sends no request', async () => {
      const t = await hydrateFailure()
      const Page = t.pages[pageName]
      renderToString(
        <Provider store={t.client}>
          <Page />
        </Provider>,
      )
      expect(t.calls).toEqual(['server'])
    })
  },
)

describe.each([
  ['useStartQuery + useReadQuery', 'RefPage'],
  ['useSuspenseQuery', 'SuspensePage'],
] as const)('hydrating after %s renders', (_, pageName) => {
  test('a settled entry is skipped while the client request runs', async () => {
    const t = setup()
    const Page = t.pages[pageName]
    t.server.dispatch(t.api.endpoints.getPost.initiate(1))
    await t.settle('server', { data: 'from server' })
    const payload = t.server.dispatch(dehydrate(t.api))
    function LateHydration({ children }: { children: ReactNode }) {
      useEffect(() => {
        t.client.dispatch(hydrate(t.api, payload))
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
        hydrate(
          t.api,
          t.server.dispatch(dehydrate(t.api, { includePending: true })),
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
    const payload = t.server.dispatch(dehydrate(t.api))
    function RenderHydration({ children }: { children: ReactNode }) {
      useState(() => t.client.dispatch(hydrate(t.api, payload)))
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
      hydrate(t.api, t.server.dispatch(dehydrate(t.api, { includePending }))),
    )
    await t.renderPage(<t.pages.FeedPage />)
    if (includePending) await t.settle('server', { data: 'server page' })
    expect(post()).toBe('server page')
    expect(t.calls).toEqual(['server'])
    cleanup()
  }
})
