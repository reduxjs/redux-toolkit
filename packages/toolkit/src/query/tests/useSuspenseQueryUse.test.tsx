import { configureStore } from '@reduxjs/toolkit'
import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import { act, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Suspense } from 'react'
import { Provider } from 'react-redux'

const usedThenables = vi.hoisted(() => [] as PromiseLike<unknown>[])

vi.mock('@internal/query/react/reactImports', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@internal/query/react/reactImports')>()
  const { reactUse } = actual
  return {
    ...actual,
    reactUse:
      reactUse &&
      (<T,>(usable: PromiseLike<T>) => {
        usedThenables.push(usable)
        return reactUse(usable)
      }),
  }
})

interface Post {
  id: number
  title: string
}

function setup() {
  const settlers = new Map<number, (post: Post) => void>()
  const api = createApi({
    baseQuery: fakeBaseQuery<{ message: string }>(),
    endpoints: (build) => ({
      getPost: build.query<Post, number>({
        queryFn: (id) =>
          new Promise((resolve) => {
            settlers.set(id, (data) => resolve({ data }))
          }),
      }),
    }),
  })
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (gDM) => gDM().concat(api.middleware),
  })
  const settle = async (id: number) => {
    await act(async () => {
      await vi.waitFor(() => expect(settlers.has(id)).toBe(true))
      settlers.get(id)?.({ id, title: `post ${id}` })
    })
    // React retries the suspended render after the promise chain settles.
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  function PostView({ id }: { id: number }) {
    const { data } = api.useSuspenseGetPostQuery(id)
    return <div data-testid="post">{data.title}</div>
  }
  // Rendering inside an async `act` lets React retry suspended renders.
  const renderPost = async (id: number) => {
    let result!: ReturnType<typeof render>
    await act(async () => {
      result = render(
        <Provider store={store}>
          <Suspense fallback={<div data-testid="fallback" />}>
            <PostView id={id} />
          </Suspense>
        </Provider>,
      )
    })
    return result
  }
  return { api, store, settle, renderPost }
}

// The mock above replaces a source module, so it has no effect when the
// tests run against the built package.
const describeReact19FromSource =
  ((await import('react')) as { use?: unknown }).use && !process.env.TEST_DIST
    ? describe
    : describe.skip

describeReact19FromSource('useSuspenseQuery: thenables passed to use()', () => {
  beforeEach(() => {
    usedThenables.length = 0
  })

  test('the render that shows data passes the same promise it suspended on', async () => {
    const { settle, renderPost } = setup()
    await renderPost(1)
    expect(screen.getByTestId('fallback')).toBeTruthy()
    const suspendedOn = usedThenables.at(-1)
    expect(suspendedOn).toBeDefined()
    const callsWhileSuspended = usedThenables.length

    await settle(1)
    expect((await screen.findByTestId('post')).textContent).toBe('post 1')
    expect(usedThenables.length).toBeGreaterThan(callsWhileSuspended)
    expect(usedThenables.at(-1)).toBe(suspendedOn)
  })

  test('re-renders with the same data pass the same thenable', async () => {
    const { settle, renderPost } = setup()
    const { rerender } = await renderPost(1)
    await settle(1)
    await screen.findByTestId('post')
    const first = usedThenables.at(-1)
    const callsBefore = usedThenables.length
    rerender(<div />)
    await renderPost(1)
    expect(screen.getByTestId('post').textContent).toBe('post 1')
    expect(usedThenables.length).toBeGreaterThan(callsBefore)
    expect(usedThenables.at(-1)).toBe(first)
  })

  test('data the hook never waited for gets an already fulfilled thenable', async () => {
    const { api, store, renderPost } = setup()
    await act(async () => {
      await store.dispatch(
        api.util.upsertQueryData('getPost', 2, { id: 2, title: 'post 2' }),
      )
    })
    await renderPost(2)
    expect(screen.getByTestId('post').textContent).toBe('post 2')
    expect(usedThenables).toHaveLength(1)
    expect(usedThenables[0]).toMatchObject({
      status: 'fulfilled',
      value: { id: 2, title: 'post 2' },
    })
  })
})
