import { configureStore } from '@reduxjs/toolkit'
import type {
  TypedInfiniteQueryRef,
  TypedQueryRef,
} from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  useReadQuery,
} from '@reduxjs/toolkit/query/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  Component,
  StrictMode,
  Suspense,
  startTransition,
  useDeferredValue,
  useState,
} from 'react'
import { Provider } from 'react-redux'

type ItemRef = TypedQueryRef<string, string>
type FeedRef = TypedInfiniteQueryRef<string, string, number>

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

// Requests past this count never settle, so a component that keeps
// resending a failed request can't loop forever.
const MAX_REQUESTS = 8

class ErrorBoundary extends Component<
  { children: ReactNode; onReset?: () => void },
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
            this.props.onReset?.()
            this.setState({ error: undefined })
          }}
        >
          reset
        </button>
      </>
    )
  }
}

const Boundaries = ({
  children,
  onReset,
}: {
  children: ReactNode
  onReset?: () => void
}) => (
  <ErrorBoundary onReset={onReset}>
    <Suspense fallback={<div>fallback</div>}>{children}</Suspense>
  </ErrorBoundary>
)

// React only retries a suspended render when an `act` call ends, so a
// repeating request needs one call per attempt to reach `MAX_REQUESTS`.
const settle = async () => {
  for (let i = 0; i < MAX_REQUESTS + 2; i++) await act(() => tick(10))
}

function setup(options: { refetchOnMountOrArgChange?: boolean } = {}) {
  const calls: string[] = []
  const failing = new Set<string>()
  const respond = async (arg: string) => {
    calls.push(arg)
    if (calls.length > MAX_REQUESTS) return new Promise<never>(() => {})
    await tick(5)
    return failing.has(arg)
      ? { error: { message: `failed ${arg}` } }
      : { data: `data ${arg}` }
  }
  const api = createApi({
    baseQuery: fakeBaseQuery<{ message: string }>(),
    endpoints: (build) => ({
      getItem: build.query<string, string>({ queryFn: respond }),
      getFeed: build.infiniteQuery<string, string, number>({
        infiniteQueryOptions: {
          initialPageParam: 0,
          getNextPageParam: (_last, _all, lastParam) => lastParam + 1,
        },
        queryFn: ({ queryArg }) => respond(queryArg),
      }),
    }),
  })
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (gDM) => gDM().concat(api.middleware),
  })

  function ItemReader({ arg }: { arg: string }) {
    const [queryRef, { refetch }] = api.endpoints.getItem.useStartQuery(
      arg,
      options,
    )
    return (
      <>
        <button onClick={() => refetch()}>refetch</button>
        <Boundaries
          onReset={() =>
            store.dispatch(api.util.resetQueryError('getItem', arg))
          }
        >
          <ItemContent queryRef={queryRef} />
        </Boundaries>
      </>
    )
  }
  function ItemContent({ queryRef }: { queryRef: ItemRef }) {
    return <div data-testid="content">{useReadQuery(queryRef).data}</div>
  }

  function FeedReader({ arg }: { arg: string }) {
    const [queryRef, { refetch }] = api.endpoints.getFeed.useStartInfiniteQuery(
      arg,
      options,
    )
    return (
      <>
        <button onClick={() => refetch()}>refetch</button>
        <Boundaries
          onReset={() =>
            store.dispatch(api.util.resetQueryError('getFeed', arg))
          }
        >
          <FeedContent queryRef={queryRef} />
        </Boundaries>
      </>
    )
  }
  function FeedContent({ queryRef }: { queryRef: FeedRef }) {
    return (
      <div data-testid="content">{useReadQuery(queryRef).data.pages[0]}</div>
    )
  }

  const renderAsync = async (ui: ReactNode) => {
    await act(async () => {
      render(<Provider store={store}>{ui}</Provider>)
    })
    await settle()
  }

  return { api, store, calls, failing, ItemReader, FeedReader, renderAsync }
}

const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByText(name))
  })
  await settle()
}

const content = () => screen.queryByTestId('content')?.textContent
const error = () => screen.queryByTestId('error')?.textContent

let consoleErrorSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  consoleErrorSpy.mockRestore()
})

const args = ['a', 'b', 'c']

function TransitionApp({ Reader }: { Reader: (p: { arg: string }) => any }) {
  const [arg, setArg] = useState('a')
  return (
    <>
      {args.map((next) => (
        <button key={next} onClick={() => startTransition(() => setArg(next))}>
          {next}
        </button>
      ))}
      <Reader arg={arg} />
    </>
  )
}

function DeferredApp({ Reader }: { Reader: (p: { arg: string }) => any }) {
  const [arg, setArg] = useState('a')
  const deferredArg = useDeferredValue(arg)
  return (
    <>
      {args.map((next) => (
        <button key={next} onClick={() => setArg(next)}>
          {next}
        </button>
      ))}
      <Reader arg={deferredArg} />
    </>
  )
}

describe.each([
  ['useStartQuery', 'ItemReader', 'getItem'],
  ['useStartInfiniteQuery', 'FeedReader', 'getFeed'],
] as const)(
  '%s: a request that fails before its render commits',
  (_, readerKey, endpointName) => {
    describe.each([
      ['startTransition', TransitionApp],
      ['useDeferredValue', DeferredApp],
    ] as const)('arg changed through %s', (_, App) => {
      test.each([
        ['default', false],
        ['StrictMode', true],
      ])('shows the error and stops requesting (%s)', async (_, strict) => {
        const t = setup()
        t.failing.add('b')
        const app = <App Reader={t[readerKey]} />
        await t.renderAsync(strict ? <StrictMode>{app}</StrictMode> : app)
        expect(content()).toBe('data a')
        await click('b')
        expect(error()).toBe('failed b')
        expect(t.calls).toEqual(['a', 'b'])
      })

      test('resetQueryError retries', async () => {
        const t = setup()
        t.failing.add('b')
        await t.renderAsync(<App Reader={t[readerKey]} />)
        await click('b')
        t.failing.clear()
        await click('reset')
        expect(t.calls).toEqual(['a', 'b', 'b'])
        expect(content()).toBe('data b')
      })

      test('refetch from the start hook retries', async () => {
        const t = setup()
        t.failing.add('b')
        await t.renderAsync(<App Reader={t[readerKey]} />)
        await click('b')
        t.failing.clear()
        await click('refetch')
        expect(t.calls).toEqual(['a', 'b', 'b'])
        await click('reset')
        expect(content()).toBe('data b')
      })

      test.each([
        ['succeeds', false],
        ['fails', true],
      ])(
        'refetchOnMountOrArgChange does not repeat a request that %s before the commit',
        async (_, fails) => {
          const t = setup({ refetchOnMountOrArgChange: true })
          if (fails) t.failing.add('b')
          await t.renderAsync(<App Reader={t[readerKey]} />)
          await click('b')
          expect(fails ? error() : content()).toBe(
            fails ? 'failed b' : 'data b',
          )
          expect(t.calls).toEqual(['a', 'b'])
          // A cached entry still refetches
          await click('a')
          expect(t.calls).toEqual(['a', 'b', 'a'])
        },
      )
    })

    test.each([
      ['default', false],
      ['StrictMode', true],
    ])(
      'changing to another arg and back retries the failed arg (%s)',
      async (_, strict) => {
        const t = setup()
        const Reader = t[readerKey]
        const KeyedReader = ({ arg }: { arg: string }) => (
          <Reader key={arg} arg={arg} />
        )
        t.failing.add('b')
        const app = <TransitionApp Reader={KeyedReader} />
        await t.renderAsync(strict ? <StrictMode>{app}</StrictMode> : app)
        await click('b')
        expect(error()).toBe('failed b')
        await click('c')
        expect(content()).toBe('data c')
        t.failing.clear()
        await click('b')
        expect(content()).toBe('data b')
        expect(t.calls).toEqual(['a', 'b', 'c', 'b'])
      },
    )

    test('a first render whose only Suspense boundary is above the start hook sends one request', async () => {
      const t = setup()
      t.failing.add('a')
      const { getItem, getFeed } = t.api.endpoints
      function ItemPage() {
        return <Loaded queryRef={getItem.useStartQuery('a')[0]} />
      }
      function FeedPage() {
        return <Loaded queryRef={getFeed.useStartInfiniteQuery('a')[0]} />
      }
      function Loaded({ queryRef }: { queryRef: ItemRef | FeedRef }) {
        useReadQuery(queryRef as ItemRef)
        return <div data-testid="content">loaded</div>
      }
      await t.renderAsync(
        <Boundaries
          onReset={() =>
            endpointName === 'getItem'
              ? t.store.dispatch(t.api.util.resetQueryError('getItem', 'a'))
              : t.store.dispatch(t.api.util.resetQueryError('getFeed', 'a'))
          }
        >
          {endpointName === 'getItem' ? <ItemPage /> : <FeedPage />}
        </Boundaries>,
      )
      expect(t.calls).toEqual(['a'])
      expect(error()).toBe('failed a')
      t.failing.clear()
      await click('reset')
      expect(t.calls).toEqual(['a', 'a'])
      expect(content()).toBe('loaded')
    })
  },
)
