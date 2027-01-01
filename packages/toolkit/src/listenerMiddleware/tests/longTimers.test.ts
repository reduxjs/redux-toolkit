import {
  configureStore,
  createAction,
  createListenerMiddleware,
} from '@reduxjs/toolkit'

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000

describe('listener timers longer than the maximum timer delay', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const start = createAction('start')

  test.each([
    ['delay', (api: any) => api.delay(THIRTY_DAYS)],
    ['take', (api: any) => api.take(() => false, THIRTY_DAYS)],
    ['condition', (api: any) => api.condition(() => false, Infinity)],
  ])('%s does not finish immediately', async (_name, wait) => {
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    const listenerMiddleware = createListenerMiddleware()
    const store = configureStore({
      reducer: () => 0,
      middleware: (gDM) => gDM().prepend(listenerMiddleware.middleware),
    })
    let finished = false
    listenerMiddleware.startListening({
      actionCreator: start,
      effect: async (_, api) => {
        try {
          await wait(api)
        } finally {
          // also set when the wait is rejected
          finished = true
        }
      },
    })
    store.dispatch(start())
    await vi.advanceTimersByTimeAsync(1000)
    expect(finished).toBe(false)
    const delays = setTimeoutSpy.mock.calls.map(([, ms]) => ms ?? 0)
    expect(Math.max(...delays)).toBe(2_147_483_647)
    listenerMiddleware.clearListeners()
  })
})
