import { createApi, setupListeners } from '@reduxjs/toolkit/query/react'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { delay } from 'msw'
import { setupApiStore } from '../../tests/utils/helpers'

// Just setup a temporary in-memory counter for tests that `getIncrementedAmount`.
// This can be used to test how many renders happen due to data changes or
// the refetching behavior of components.
let amount = 0

const defaultApi = createApi({
  baseQuery: async (arg: any) => {
    await delay(150)
    if ('amount' in arg.body) {
      amount += 1
    }
    return {
      data: arg?.body
        ? { ...arg.body, ...(amount ? { amount } : {}) }
        : undefined,
    }
  },
  endpoints: (build) => ({
    getIncrementedAmount: build.query<any, void>({
      query: () => ({
        url: '',
        body: {
          amount,
        },
      }),
    }),
  }),
  refetchOnFocus: true,
  refetchOnReconnect: true,
})

const storeRef = setupApiStore(defaultApi)

const getIncrementedAmountState = () =>
  storeRef.store.getState().api.queries['getIncrementedAmount(undefined)']

afterEach(() => {
  amount = 0
})

describe('refetchOnFocus tests', () => {
  test('useQuery hook respects refetchOnFocus: true when set in createApi options', async () => {
    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery())
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    render(<User />, { wrapper: storeRef.wrapper })

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    fireEvent.focus(window)

    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('2'),
    )
  })

  test('useQuery hook respects refetchOnFocus: false from a hook and overrides createApi defaults', async () => {
    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnFocus: false,
        }))
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    render(<User />, { wrapper: storeRef.wrapper })

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    fireEvent.focus(window)

    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )
  })

  test('useQuery hook prefers refetchOnFocus: true when multiple components have different configurations', async () => {
    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnFocus: false,
        }))
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    function UserWithRefetchTrue() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnFocus: true,
        }))
      return <div />
    }

    render(
      <div>
        <User />
        <UserWithRefetchTrue />
      </div>,
      { wrapper: storeRef.wrapper },
    )

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    fireEvent.focus(window)
    expect(screen.getByTestId('isLoading').textContent).toBe('false')
    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('2'),
    )
  })

  test('useQuery hook cleans data if refetch without active subscribers', async () => {
    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnFocus: true,
        }))
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    const { unmount } = render(<User />, { wrapper: storeRef.wrapper })

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    unmount()

    expect(getIncrementedAmountState()).not.toBeUndefined()

    fireEvent.focus(window)

    await delay(1)
    expect(getIncrementedAmountState()).toBeUndefined()
  })
})

describe('refetchOnReconnect tests', () => {
  test('useQuery hook respects refetchOnReconnect: true when set in createApi options', async () => {
    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery())
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    render(<User />, { wrapper: storeRef.wrapper })

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    act(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })

    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('2'),
    )
  })

  test('useQuery hook should not refetch when refetchOnReconnect: false from a hook and overrides createApi defaults', async () => {
    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnReconnect: false,
        }))
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    render(<User />, { wrapper: storeRef.wrapper })

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    act(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    expect(screen.getByTestId('isFetching').textContent).toBe('false')
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )
  })

  test('useQuery hook prefers refetchOnReconnect: true when multiple components have different configurations', async () => {
    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnReconnect: false,
        }))
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    function UserWithRefetchTrue() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnReconnect: true,
        }))
      return <div />
    }

    render(
      <div>
        <User />
        <UserWithRefetchTrue />
      </div>,
      { wrapper: storeRef.wrapper },
    )

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    act(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })

    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('2'),
    )
  })
})

describe('customListenersHandler', () => {
  const storeRef = setupApiStore(defaultApi, undefined, {
    withoutListeners: true,
  })

  test('setupListeners accepts a custom callback and executes it', async () => {
    const consoleSpy = vi.spyOn(console, 'log')
    consoleSpy.mockImplementation((...args: any[]) => {
      // console.info(...args)
    })
    const dispatchSpy = vi.spyOn(storeRef.store, 'dispatch')

    let unsubscribe = () => {}
    unsubscribe = setupListeners(
      storeRef.store.dispatch,
      (dispatch, actions) => {
        const handleOnline = () =>
          dispatch(defaultApi.internalActions.onOnline())
        window.addEventListener('online', handleOnline, false)
        console.log('setup!')
        return () => {
          window.removeEventListener('online', handleOnline)
          console.log('cleanup!')
        }
      },
    )

    await delay(150)

    let data, isLoading, isFetching

    function User() {
      ;({ data, isFetching, isLoading } =
        defaultApi.endpoints.getIncrementedAmount.useQuery(undefined, {
          refetchOnReconnect: true,
        }))
      return (
        <div>
          <div data-testid="isLoading">{String(isLoading)}</div>
          <div data-testid="isFetching">{String(isFetching)}</div>
          <div data-testid="amount">{String(data?.amount)}</div>
        </div>
      )
    }

    render(<User />, { wrapper: storeRef.wrapper })

    expect(consoleSpy).toHaveBeenCalledWith('setup!')

    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isLoading').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('1'),
    )

    act(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    expect(dispatchSpy).toHaveBeenCalled()

    // Ignore RTKQ middleware internal data calls
    const mockCallsWithoutInternals = dispatchSpy.mock.calls.filter((call) => {
      const type = (call[0] as any)?.type ?? ''
      const reIsInternal = /internal/i
      return !reIsInternal.test(type)
    })

    expect(
      defaultApi.internalActions.onOnline.match(
        mockCallsWithoutInternals[1][0] as any,
      ),
    ).toBe(true)

    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('true'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('isFetching').textContent).toBe('false'),
    )
    await waitFor(() =>
      expect(screen.getByTestId('amount').textContent).toBe('2'),
    )

    unsubscribe()
    expect(consoleSpy).toHaveBeenCalledWith('cleanup!')
  })
})

describe('focus and subscription bookkeeping', () => {
  const makeFocusApi = (
    apiOptions: { refetchOnFocus?: boolean; refetchOnReconnect?: boolean } = {},
  ) => {
    const requests: string[] = []

    const api = createApi({
      baseQuery: async (arg: string) => {
        requests.push(arg)
        return { data: `data-${arg}-${requests.length}` }
      },
      endpoints: (build) => ({
        getThing: build.query<string, string>({ query: (arg) => arg }),
      }),
      ...apiOptions,
    })

    const { store } = setupApiStore(api, undefined, {
      withoutTestLifecycles: true,
    })

    return { api, store, requests }
  }

  const key = 'getThing("a")'

  test('config.focused and config.online are read from the DOM when the store is created', () => {
    const onLineSpy = vi
      .spyOn(navigator, 'onLine', 'get')
      .mockReturnValue(false)
    const visibilitySpy = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')

    try {
      const { store } = makeFocusApi()

      expect(store.getState().api.config.online).toBe(false)
      expect(store.getState().api.config.focused).toBe(false)
    } finally {
      onLineSpy.mockRestore()
      visibilitySpy.mockRestore()
    }
  })

  test('resetApiState keeps the current focused and online values', () => {
    const { api, store } = makeFocusApi()
    const getConfig = () => store.getState().api.config

    store.dispatch(api.internalActions.onFocusLost())
    store.dispatch(api.internalActions.onOffline())
    store.dispatch(api.util.resetApiState())
    expect(getConfig()).toMatchObject({ focused: false, online: false })

    store.dispatch(api.internalActions.onFocus())
    store.dispatch(api.internalActions.onOnline())
    store.dispatch(api.util.resetApiState())
    expect(getConfig()).toMatchObject({ focused: true, online: true })
  })

  test('skipPollingIfUnfocused keeps polling after resetApiState in a tab that was opened in the background', async () => {
    vi.useFakeTimers()
    const visibilitySpy = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')
    let removeListeners = () => {}

    try {
      const baseQuery = vi.fn(async (arg: string) => ({ data: arg }))
      const api = createApi({
        baseQuery,
        endpoints: (build) => ({
          getThing: build.query<string, string>({ query: (arg) => arg }),
        }),
      })
      const { store, wrapper } = setupApiStore(api, undefined, {
        withoutTestLifecycles: true,
      })
      removeListeners = setupListeners(store.dispatch)

      // The user switches to the tab
      visibilitySpy.mockReturnValue('visible')
      fireEvent(document, new Event('visibilitychange', { bubbles: true }))

      const { unmount } = renderHook(
        () =>
          api.endpoints.getThing.useQuery('a', {
            pollingInterval: 1000,
            skipPollingIfUnfocused: true,
          }),
        { wrapper },
      )
      await act(() => vi.advanceTimersByTimeAsync(1500))
      expect(baseQuery).toHaveBeenCalledTimes(2)

      baseQuery.mockClear()
      act(() => void store.dispatch(api.util.resetApiState()))
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(baseQuery).toHaveBeenCalledTimes(1)

      await act(() => vi.advanceTimersByTimeAsync(2500))
      expect(baseQuery).toHaveBeenCalledTimes(3)

      unmount()
    } finally {
      removeListeners()
      visibilitySpy.mockRestore()
      vi.useRealTimers()
    }
  })

  test('state.subscriptions is synced from the middleware after a delay of about 500ms', async () => {
    vi.useFakeTimers()
    try {
      const { api, store } = makeFocusApi()

      const promise = store.dispatch(api.endpoints.getThing.initiate('a'))
      await vi.advanceTimersByTimeAsync(0)
      await promise

      await vi.advanceTimersByTimeAsync(480)
      expect(store.getState().api.subscriptions[key]).toBeUndefined()

      await vi.advanceTimersByTimeAsync(40)
      expect(
        Object.keys(store.getState().api.subscriptions[key] ?? {}),
      ).toEqual([promise.requestId])

      promise.unsubscribe()
    } finally {
      vi.useRealTimers()
    }
  })

  test('a focus refetch reaches a subscriber that is not yet synced into state.subscriptions', async () => {
    const { api, store, requests } = makeFocusApi()

    const promise = store.dispatch(
      api.endpoints.getThing.initiate('a', {
        subscriptionOptions: { refetchOnFocus: true },
      }),
    )
    await promise
    expect(store.getState().api.subscriptions[key]).toBeUndefined()

    store.dispatch(api.internalActions.onFocus())
    await delay(10)

    expect(requests).toEqual(['a', 'a'])

    promise.unsubscribe()
  })

  // https://github.com/TanStack/query/pull/9927
  test('polling and focus still refetch after a background refetch fails', async () => {
    vi.useFakeTimers()
    try {
      let response: { data: string } | { error: string } = { data: 'first' }
      const baseQuery = vi.fn(async (_arg: string) => response)
      const api = createApi({
        baseQuery,
        endpoints: (build) => ({
          getThing: build.query<string, string>({ query: (arg) => arg }),
        }),
      })
      const { store } = setupApiStore(api, undefined, {
        withoutTestLifecycles: true,
      })
      const getEntry = () => store.getState().api.queries[key]

      const promise = store.dispatch(
        api.endpoints.getThing.initiate('a', {
          subscriptionOptions: { refetchOnFocus: true, pollingInterval: 1000 },
        }),
      )
      await promise

      response = { error: 'offline' }
      await vi.advanceTimersByTimeAsync(1000)
      expect(getEntry()?.status).toBe('rejected')
      expect(baseQuery).toHaveBeenCalledTimes(2)

      await vi.advanceTimersByTimeAsync(1000)
      expect(baseQuery).toHaveBeenCalledTimes(3)

      response = { data: 'recovered' }
      store.dispatch(api.internalActions.onFocus())
      await vi.advanceTimersByTimeAsync(0)
      expect(baseQuery).toHaveBeenCalledTimes(4)
      expect(getEntry()?.data).toBe('recovered')

      promise.unsubscribe()
    } finally {
      vi.useRealTimers()
    }
  })

  test('a cache entry with no subscribers is kept on focus when refetchOnFocus is off globally', async () => {
    const { api, store } = makeFocusApi({ refetchOnFocus: false })

    const promise = store.dispatch(api.endpoints.getThing.initiate('a'))
    await promise
    promise.unsubscribe()

    store.dispatch(api.internalActions.onFocus())
    await delay(10)

    expect(store.getState().api.queries[key]?.status).toBe('fulfilled')
  })
})
