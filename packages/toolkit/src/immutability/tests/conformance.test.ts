import { configureStore } from '@reduxjs/toolkit'
import { createApi } from '@reduxjs/toolkit/query'
import { enableMapSet } from 'immer'
import { immerAdapterWithPatches } from '../immerAdapter'
import { runImmutabilityAdapterConformance } from './conformance'
import { mutativeAdapterWithPatches } from './mutativeAdapter'

// The Immer adapter reports Map and Set as draftable, but Immer only drafts
// them after the app enables its MapSet plugin.
enableMapSet()

const runner = { describe, it, expect }

runImmutabilityAdapterConformance('immer', immerAdapterWithPatches, runner)

runImmutabilityAdapterConformance(
  'mutative',
  mutativeAdapterWithPatches,
  runner,
)

describe('createApi with the Mutative adapter', () => {
  type Todo = { id: number; title: string; done: boolean }

  const serverTodos = (): Todo[] => [
    { id: 1, title: 'a', done: false },
    { id: 2, title: 'b', done: false },
  ]

  function setup() {
    const api = createApi({
      immutability: mutativeAdapterWithPatches,
      baseQuery: () => ({ data: serverTodos() }),
      endpoints: (build) => ({
        getTodos: build.query<Todo[], number>({ query: (list) => list }),
      }),
    })
    const store = configureStore({
      reducer: { api: api.reducer },
      middleware: (getDefault) => getDefault().concat(api.middleware),
    })
    const selectTodos = () =>
      api.endpoints.getTodos.select(1)(store.getState()).data
    return { api, store, selectTodos }
  }

  it('updateQueryData and undo with two overlapping optimistic updates', async () => {
    const { api, store, selectTodos } = setup()
    await store.dispatch(api.endpoints.getTodos.initiate(1))

    const first = store.dispatch(
      api.util.updateQueryData('getTodos', 1, (draft) => {
        draft[0].done = true
      }),
    )
    const second = store.dispatch(
      api.util.updateQueryData('getTodos', 1, (draft) => {
        draft.push({ id: 3, title: 'c', done: false })
      }),
    )
    expect(selectTodos()!.map((todo) => todo.done)).toEqual([
      true,
      false,
      false,
    ])

    first.undo()
    expect(selectTodos()).toEqual([
      ...serverTodos(),
      { id: 3, title: 'c', done: false },
    ])

    second.undo()
    expect(selectTodos()).toEqual(serverTodos())
    expect(Object.isFrozen(selectTodos()![0])).toBe(true)
  })

  it('patchQueryData', async () => {
    const { api, store, selectTodos } = setup()
    await store.dispatch(api.endpoints.getTodos.initiate(1))
    const before = selectTodos()!

    store.dispatch(
      api.util.patchQueryData('getTodos', 1, [
        { op: 'replace', path: [0, 'title'], value: 'patched' },
      ]),
    )

    expect(selectTodos()![0].title).toBe('patched')
    expect(selectTodos()![1]).toBe(before[1])
    expect(before[0].title).toBe('a')
  })

  it('subscription sync runs without console warnings', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers()
    try {
      const { api, store } = setup()
      const getSubscribedKeys = () =>
        Object.entries(store.getState().api.subscriptions)
          .filter(([, subscribers]) => Object.keys(subscribers!).length > 0)
          .map(([queryCacheKey]) => queryCacheKey)

      const first = store.dispatch(api.endpoints.getTodos.initiate(1))
      const second = store.dispatch(api.endpoints.getTodos.initiate(2))
      await Promise.all([first, second])
      await vi.advanceTimersByTimeAsync(1000)
      expect(getSubscribedKeys()).toEqual(['getTodos(1)', 'getTodos(2)'])

      first.unsubscribe()
      await vi.advanceTimersByTimeAsync(1000)
      expect(getSubscribedKeys()).toEqual(['getTodos(2)'])

      expect(warn).not.toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      warn.mockRestore()
      error.mockRestore()
    }
  })
})
