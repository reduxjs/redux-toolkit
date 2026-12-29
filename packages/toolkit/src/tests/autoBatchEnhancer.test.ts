import type { AutoBatchOptions } from '@reduxjs/toolkit'
import {
  configureStore,
  createSlice,
  prepareAutoBatched,
} from '@reduxjs/toolkit'
import { debounce } from 'lodash'
import { delay } from '../utils'

interface CounterState {
  value: number
}

const counterSlice = createSlice({
  name: 'counter',
  initialState: { value: 0 } as CounterState,
  reducers: {
    incrementBatched: {
      // Batched, low-priority
      reducer(state) {
        state.value += 1
      },
      prepare: prepareAutoBatched<void>(),
    },
    // Not batched, normal priority
    decrementUnbatched(state) {
      state.value -= 1
    },
    throwUnbatched() {
      throw new Error('reducer error')
    },
  },
})
const { incrementBatched, decrementUnbatched, throwUnbatched } =
  counterSlice.actions

const makeStore = (autoBatchOptions?: AutoBatchOptions) => {
  return configureStore({
    reducer: counterSlice.reducer,
    enhancers: (getDefaultEnhancers) =>
      getDefaultEnhancers({
        autoBatch: autoBatchOptions,
      }),
  })
}

let store: ReturnType<typeof makeStore>

let subscriptionNotifications = 0

const cases: AutoBatchOptions[] = [
  { type: 'tick' },
  { type: 'raf' },
  { type: 'timer', timeout: 0 },
  { type: 'timer', timeout: 10 },
  { type: 'timer', timeout: 20 },
  {
    type: 'callback',
    queueNotification: debounce((notify: () => void) => {
      notify()
    }, 5),
  },
]

describe.each(cases)('autoBatchEnhancer: %j', (autoBatchOptions) => {
  beforeEach(() => {
    subscriptionNotifications = 0
    store = makeStore(autoBatchOptions)

    store.subscribe(() => {
      subscriptionNotifications++
    })
  })
  test('Does not alter normal subscription notification behavior', async () => {
    store.dispatch(decrementUnbatched())
    expect(subscriptionNotifications).toBe(1)
    store.dispatch(decrementUnbatched())
    expect(subscriptionNotifications).toBe(2)
    store.dispatch(decrementUnbatched())
    expect(subscriptionNotifications).toBe(3)
    store.dispatch(decrementUnbatched())

    await delay(25)

    expect(subscriptionNotifications).toBe(4)
  })

  test('Only notifies once if several batched actions are dispatched in a row', async () => {
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)
    store.dispatch(incrementBatched())

    await delay(25)

    expect(subscriptionNotifications).toBe(1)
  })

  test('Notifies immediately if a non-batched action is dispatched', async () => {
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)
    store.dispatch(decrementUnbatched())
    expect(subscriptionNotifications).toBe(1)
    store.dispatch(incrementBatched())

    await delay(25)

    expect(subscriptionNotifications).toBe(2)
  })

  test('Does not notify at end of tick if last action was normal priority', async () => {
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)
    store.dispatch(decrementUnbatched())
    expect(subscriptionNotifications).toBe(1)
    store.dispatch(incrementBatched())
    store.dispatch(decrementUnbatched())
    expect(subscriptionNotifications).toBe(2)
    store.dispatch(decrementUnbatched())
    expect(subscriptionNotifications).toBe(3)

    await delay(25)

    expect(subscriptionNotifications).toBe(3)
  })
})

describe.each(cases)(
  'autoBatchEnhancer with fake timers: %j',
  (autoBatchOptions) => {
    beforeAll(() => {
      vitest.useFakeTimers({
        toFake: ['setTimeout', 'queueMicrotask', 'requestAnimationFrame'],
      })
    })
    afterAll(() => {
      vitest.useRealTimers()
    })
    beforeEach(() => {
      subscriptionNotifications = 0
      store = makeStore(autoBatchOptions)

      store.subscribe(() => {
        subscriptionNotifications++
      })
    })
    test('Does not alter normal subscription notification behavior', () => {
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(1)
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(2)
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(3)
      store.dispatch(decrementUnbatched())

      vitest.runAllTimers()

      expect(subscriptionNotifications).toBe(4)
    })

    test('Keeps separate subscriptions for the same listener', () => {
      const listener = vitest.fn()
      const unsubscribe = store.subscribe(listener)
      store.subscribe(listener)

      store.dispatch(incrementBatched())
      expect(listener).not.toHaveBeenCalled()
      vitest.runAllTimers()
      expect(listener).toHaveBeenCalledTimes(2)

      unsubscribe()
      unsubscribe()
      store.dispatch(incrementBatched())
      expect(listener).toHaveBeenCalledTimes(2)
      vitest.runAllTimers()
      expect(listener).toHaveBeenCalledTimes(3)
    })

    test('Uses the listeners present at the start of a batched notification', () => {
      const calls: string[] = []
      let unsubscribeSecond: () => void
      const unsubscribeFirst = store.subscribe(() => {
        calls.push('first')
        unsubscribeFirst()
        unsubscribeSecond()
        store.subscribe(() => calls.push('new'))
      })
      unsubscribeSecond = store.subscribe(() => calls.push('second'))

      store.dispatch(incrementBatched())
      vitest.runAllTimers()
      expect(calls).toEqual(['first', 'second'])

      store.dispatch(incrementBatched())
      vitest.runAllTimers()
      expect(calls).toEqual(['first', 'second', 'new'])
    })

    test('Only notifies once if several batched actions are dispatched in a row', () => {
      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)
      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)
      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)
      store.dispatch(incrementBatched())

      vitest.runAllTimers()

      expect(subscriptionNotifications).toBe(1)
    })

    test('Notifies immediately if a non-batched action is dispatched', () => {
      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)
      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(1)
      store.dispatch(incrementBatched())

      vitest.runAllTimers()

      expect(subscriptionNotifications).toBe(2)
    })

    test('Does not notify at end of tick if last action was normal priority', () => {
      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)
      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(1)
      store.dispatch(incrementBatched())
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(2)
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(3)

      vitest.runAllTimers()

      expect(subscriptionNotifications).toBe(3)
    })

    test('Still notifies about batched actions if a non-batched action throws', () => {
      store.dispatch(incrementBatched())
      expect(() => store.dispatch(throwUnbatched())).toThrow('reducer error')
      expect(store.getState().value).toBe(1)
      expect(subscriptionNotifications).toBe(0)

      vitest.runAllTimers()

      expect(subscriptionNotifications).toBe(1)
    })

    test('Does not notify again if a listener throws for a non-batched action', () => {
      const throwingListener = vi.fn(() => {
        throw new Error('listener error')
      })
      store.subscribe(throwingListener)
      store.dispatch(incrementBatched())
      expect(() => store.dispatch(decrementUnbatched())).toThrow(
        'listener error',
      )

      vitest.runAllTimers()

      expect(throwingListener).toHaveBeenCalledTimes(1)
      expect(subscriptionNotifications).toBe(1)
    })

    test('Does not notify if a non-batched action throws with nothing pending', () => {
      store.dispatch(incrementBatched())
      store.dispatch(decrementUnbatched())
      expect(subscriptionNotifications).toBe(1)
      expect(() => store.dispatch(throwUnbatched())).toThrow('reducer error')

      vitest.runAllTimers()

      expect(subscriptionNotifications).toBe(1)
    })
  },
)

describe('autoBatchEnhancer raf with background tab fallback', () => {
  const rafCallbacks: FrameRequestCallback[] = []

  beforeAll(() => {
    vitest.useFakeTimers({ toFake: ['setTimeout'] })
    vitest.stubGlobal(
      'requestAnimationFrame',
      vitest.fn((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb)
        return rafCallbacks.length
      }),
    )
    vitest.stubGlobal('cancelAnimationFrame', vitest.fn())
  })

  afterAll(() => {
    vitest.useRealTimers()
    vitest.unstubAllGlobals()
  })

  beforeEach(() => {
    subscriptionNotifications = 0
    rafCallbacks.length = 0
    store = makeStore({ type: 'raf' })
    store.subscribe(() => {
      subscriptionNotifications++
    })
  })

  test('Notifies subscribers via setTimeout fallback when requestAnimationFrame does not fire', () => {
    store.dispatch(incrementBatched())
    store.dispatch(incrementBatched())
    store.dispatch(incrementBatched())

    expect(rafCallbacks.length).toBe(1)
    expect(subscriptionNotifications).toBe(0)

    vitest.advanceTimersByTime(100)

    expect(subscriptionNotifications).toBe(1)
    expect(store.getState().value).toBe(3)
  })

  test('Does not double-notify if both raf and setTimeout would fire', () => {
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)

    rafCallbacks[0](performance.now())
    expect(subscriptionNotifications).toBe(1)

    vitest.advanceTimersByTime(100)
    expect(subscriptionNotifications).toBe(1)
  })

  test('Does not throw if the cancelAnimationFrame global is removed before the raf callback runs', () => {
    store.dispatch(incrementBatched())
    expect(subscriptionNotifications).toBe(0)

    // Test environments like happy-dom delete window globals on teardown,
    // but the fallback timer survives and runs the same callback afterwards.
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')

    try {
      expect(() => rafCallbacks[0](performance.now())).not.toThrow()
      expect(subscriptionNotifications).toBe(1)
    } finally {
      vitest.stubGlobal('cancelAnimationFrame', vitest.fn())
    }
  })

  test('Still notifies if the environment has no cancelAnimationFrame', () => {
    vitest.stubGlobal('cancelAnimationFrame', undefined)

    try {
      store = makeStore({ type: 'raf' })
      store.subscribe(() => {
        subscriptionNotifications++
      })

      store.dispatch(incrementBatched())
      expect(subscriptionNotifications).toBe(0)

      expect(() => rafCallbacks[0](performance.now())).not.toThrow()
      expect(subscriptionNotifications).toBe(1)

      vitest.advanceTimersByTime(100)
      expect(subscriptionNotifications).toBe(1)
    } finally {
      vitest.stubGlobal('cancelAnimationFrame', vitest.fn())
    }
  })
})
