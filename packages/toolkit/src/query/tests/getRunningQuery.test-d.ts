import { configureStore } from '@reduxjs/toolkit'
import type {
  InfiniteData,
  InfiniteQueryActionCreatorResult,
  MutationActionCreatorResult,
  QueryActionCreatorResult,
} from '@reduxjs/toolkit/query'
import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'

const api = createApi({
  baseQuery: fakeBaseQuery(),
  endpoints: (build) => ({
    getPost: build.query<string, number>({
      queryFn: () => ({ data: '' }),
    }),
    getPages: build.infiniteQuery<string, string, number>({
      queryFn: () => ({ data: '' }),
      infiniteQueryOptions: {
        initialPageParam: 0,
        getNextPageParam: () => 1,
      },
    }),
    addPost: build.mutation<string, number>({
      queryFn: () => ({ data: '' }),
    }),
  }),
})

const store = configureStore({
  reducer: { [api.reducerPath]: api.reducer },
  middleware: (gDM) => gDM().concat(api.middleware),
})

describe('type tests', () => {
  test('getRunningQuery is typed per endpoint', async () => {
    const running = store.dispatch(api.endpoints.getPost.getRunningQuery(1))
    expectTypeOf(running).toEqualTypeOf<
      | QueryActionCreatorResult<
          (typeof api.endpoints.getPost)['Types']['QueryDefinition']
        >
      | undefined
    >()
    if (running) {
      expectTypeOf((await running).data).toEqualTypeOf<string | undefined>()
    }

    // @ts-expect-error
    api.endpoints.getPost.getRunningQuery('1')

    const pages = store.dispatch(api.endpoints.getPages.getRunningQuery('a'))
    expectTypeOf(pages).toEqualTypeOf<
      | InfiniteQueryActionCreatorResult<
          (typeof api.endpoints.getPages)['Types']['InfiniteQueryDefinition']
        >
      | undefined
    >()
  })

  test('util.getRunningQueryThunk is typed per endpoint', async () => {
    type PostDefinition =
      (typeof api.endpoints.getPost)['Types']['QueryDefinition']
    type PagesDefinition =
      (typeof api.endpoints.getPages)['Types']['InfiniteQueryDefinition']

    const running = store.dispatch(api.util.getRunningQueryThunk('getPost', 1))
    expectTypeOf(running).toEqualTypeOf<
      QueryActionCreatorResult<PostDefinition> | undefined
    >()
    if (running) {
      expectTypeOf((await running).data).toEqualTypeOf<string | undefined>()
      expectTypeOf(await running.unwrap()).toEqualTypeOf<string>()
    }

    const pages = store.dispatch(api.util.getRunningQueryThunk('getPages', 'a'))
    expectTypeOf(pages).toEqualTypeOf<
      InfiniteQueryActionCreatorResult<PagesDefinition> | undefined
    >()
    if (pages) {
      expectTypeOf(await pages.unwrap()).toEqualTypeOf<
        InfiniteData<string, number>
      >()
    }

    // @ts-expect-error
    api.util.getRunningQueryThunk('getPost', '1')
    // @ts-expect-error
    api.util.getRunningQueryThunk('addPost', 1)
  })

  test('util.getRunningMutationThunk is typed per endpoint', () => {
    const running = store.dispatch(
      api.util.getRunningMutationThunk('addPost', 'key'),
    )
    expectTypeOf(running).toEqualTypeOf<
      | MutationActionCreatorResult<
          (typeof api.endpoints.addPost)['Types']['MutationDefinition']
        >
      | undefined
    >()

    // @ts-expect-error
    api.util.getRunningMutationThunk('getPost', 'key')
  })

  test('initiate accepts retainFor', () => {
    api.endpoints.getPost.initiate(1, { subscribe: false, retainFor: 30 })
    api.endpoints.getPages.initiate('a', { retainFor: 30 })
    // @ts-expect-error
    api.endpoints.getPost.initiate(1, { retainFor: '30' })
  })
})
