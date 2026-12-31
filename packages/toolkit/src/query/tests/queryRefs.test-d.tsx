import type {
  InfiniteData,
  InfiniteQueryRef,
  QueryRef,
  SkipToken,
  TypedInfiniteQueryRef,
  TypedQueryRef,
  UseReadInfiniteQueryResult,
  UseReadQueryResult,
  UseStartInfiniteQueryResult,
  UseStartQueryResult,
} from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  useReadQuery,
} from '@reduxjs/toolkit/query/react'
import { configureStore } from '@reduxjs/toolkit'

interface Post {
  id: number
  title: string
}

const api = createApi({
  baseQuery: fakeBaseQuery<{ message: string }>(),
  endpoints: (build) => ({
    getPost: build.query<Post, number>({
      queryFn: (id) => ({ data: { id, title: '' } }),
    }),
    getTitles: build.query<string[], void>({
      queryFn: () => ({ data: [] }),
    }),
    getFeed: build.infiniteQuery<Post[], string, number>({
      infiniteQueryOptions: {
        initialPageParam: 0,
        getNextPageParam: (_last, _all, lastParam) => lastParam + 1,
      },
      queryFn: () => ({ data: [] }),
    }),
    updatePost: build.mutation<Post, Post>({
      queryFn: (post) => ({ data: post }),
    }),
  }),
})

const store = configureStore({
  reducer: { [api.reducerPath]: api.reducer },
  middleware: (gDM) => gDM().concat(api.middleware),
})

type GetPostDefinition = typeof api.endpoints.getPost.Types.QueryDefinition
type GetFeedDefinition =
  typeof api.endpoints.getFeed.Types.InfiniteQueryDefinition

describe('type tests', () => {
  test('useStartQuery returns a ref for the endpoint and a refetch function', () => {
    const [queryRef, { refetch }] = api.endpoints.getPost.useStartQuery(1)

    expectTypeOf(queryRef).toEqualTypeOf<QueryRef<GetPostDefinition>>()
    expectTypeOf(queryRef.endpointName).toBeString()
    expectTypeOf(refetch).toBeFunction()
  })

  test('useStartQuery checks the arg', () => {
    // @ts-expect-error
    api.endpoints.getPost.useStartQuery('1')

    api.endpoints.getTitles.useStartQuery()
    api.endpoints.getTitles.useStartQuery(undefined, {
      pollingInterval: 1000,
      retainFor: 10,
    })
  })

  test('useStartQuery has no skip option', () => {
    // @ts-expect-error
    api.endpoints.getPost.useStartQuery(1, { skip: true })
  })

  test('skipToken makes the ref possibly undefined', () => {
    const maybeId = 1 as number | SkipToken
    const [queryRef] = api.endpoints.getPost.useStartQuery(maybeId)

    expectTypeOf(queryRef).toEqualTypeOf<
      QueryRef<GetPostDefinition> | undefined
    >()

    // @ts-expect-error
    useReadQuery(queryRef)

    if (queryRef) useReadQuery(queryRef)
  })

  test('useReadQuery data is always defined', () => {
    const [queryRef] = api.endpoints.getPost.useStartQuery(1)
    const result = useReadQuery(queryRef)

    expectTypeOf(result.data).toEqualTypeOf<Post>()
    expectTypeOf(result.currentData).toEqualTypeOf<Post>()
    expectTypeOf(result.isLoading).toEqualTypeOf<false>()
    expectTypeOf(result.refetch).toBeFunction()
    expectTypeOf(result).toEqualTypeOf<UseReadQueryResult<GetPostDefinition>>()

    if (result.isError) {
      expectTypeOf(result.error).not.toBeAny()
      expectTypeOf(result.error).not.toBeUndefined()
    }
  })

  test('startQuery returns a ref for the endpoint', () => {
    const queryRef = store.dispatch(api.endpoints.getPost.startQuery(1))

    expectTypeOf(queryRef).toEqualTypeOf<QueryRef<GetPostDefinition>>()
    expectTypeOf(useReadQuery(queryRef).data).toEqualTypeOf<Post>()

    store.dispatch(api.endpoints.getPost.startQuery(1, { retainFor: 60 }))

    // @ts-expect-error
    store.dispatch(api.endpoints.getPost.startQuery('1'))
  })

  test('mutations have no startQuery or useStartQuery', () => {
    // @ts-expect-error
    api.endpoints.updatePost.startQuery

    // @ts-expect-error
    api.endpoints.updatePost.useStartQuery
  })

  test('TypedQueryRef describes a ref by result and arg types', () => {
    const [queryRef] = api.endpoints.getPost.useStartQuery(1)

    function Reader({ postRef }: { postRef: TypedQueryRef<Post, number> }) {
      return useReadQuery(postRef).data
    }
    Reader({ postRef: queryRef })

    expectTypeOf(
      useReadQuery({} as TypedQueryRef<Post, number>).data,
    ).toEqualTypeOf<Post>()
  })

  test('refs for different endpoints are not interchangeable', () => {
    const [titlesRef] = api.endpoints.getTitles.useStartQuery()

    function Reader({ postRef }: { postRef: TypedQueryRef<Post, number> }) {
      return useReadQuery(postRef).data
    }
    // @ts-expect-error
    Reader({ postRef: titlesRef })
  })

  test('UseStartQueryResult matches the hook result', () => {
    expectTypeOf(api.endpoints.getPost.useStartQuery(1)).toEqualTypeOf<
      UseStartQueryResult<GetPostDefinition>
    >()
  })

  test('useStartInfiniteQuery returns an infinite ref and page functions', () => {
    const [queryRef, { refetch, fetchNextPage, fetchPreviousPage }] =
      api.endpoints.getFeed.useStartInfiniteQuery('a', {
        initialPageParam: 2,
        retainFor: 10,
      })

    expectTypeOf(queryRef).toEqualTypeOf<InfiniteQueryRef<GetFeedDefinition>>()
    expectTypeOf(refetch).toBeFunction()
    expectTypeOf(fetchNextPage).toBeFunction()
    expectTypeOf(fetchPreviousPage).toBeFunction()
    expectTypeOf(
      api.endpoints.getFeed.useStartInfiniteQuery('a'),
    ).toEqualTypeOf<UseStartInfiniteQueryResult<GetFeedDefinition>>()

    // @ts-expect-error
    api.endpoints.getFeed.useStartInfiniteQuery(1)
    // @ts-expect-error
    api.endpoints.getFeed.useStartInfiniteQuery('a', { initialPageParam: 'x' })
    // @ts-expect-error
    api.endpoints.getFeed.useStartInfiniteQuery('a', { skip: true })
    // @ts-expect-error
    api.endpoints.getFeed.useStartQuery
    // @ts-expect-error
    api.endpoints.getPost.useStartInfiniteQuery
  })

  test('skipToken makes the infinite ref possibly undefined', () => {
    const maybeFeed = 'a' as string | SkipToken
    const [queryRef] = api.endpoints.getFeed.useStartInfiniteQuery(maybeFeed)

    expectTypeOf(queryRef).toEqualTypeOf<
      InfiniteQueryRef<GetFeedDefinition> | undefined
    >()
  })

  test('useReadQuery on an infinite ref returns pages', () => {
    const [queryRef] = api.endpoints.getFeed.useStartInfiniteQuery('a')
    const result = useReadQuery(queryRef)

    expectTypeOf(result.data).toEqualTypeOf<InfiniteData<Post[], number>>()
    expectTypeOf(result.currentData).toEqualTypeOf<
      InfiniteData<Post[], number>
    >()
    expectTypeOf(result.isLoading).toEqualTypeOf<false>()
    expectTypeOf(result.hasNextPage).toBeBoolean()
    expectTypeOf(result.isFetchingNextPage).toBeBoolean()
    expectTypeOf(result.fetchNextPage).toBeFunction()
    expectTypeOf(result.fetchPreviousPage).toBeFunction()
    expectTypeOf(result).toEqualTypeOf<
      UseReadInfiniteQueryResult<GetFeedDefinition>
    >()
  })

  test('startQuery on an infinite endpoint returns an infinite ref', () => {
    const queryRef = store.dispatch(api.endpoints.getFeed.startQuery('a'))
    expectTypeOf(queryRef).toEqualTypeOf<InfiniteQueryRef<GetFeedDefinition>>()

    store.dispatch(
      api.endpoints.getFeed.startQuery('a', {
        initialPageParam: 3,
        retainFor: 60,
      }),
    )
    store.dispatch(
      api.endpoints.getFeed.startQuery('a', {
        // @ts-expect-error
        initialPageParam: 'x',
      }),
    )
    // @ts-expect-error
    store.dispatch(api.endpoints.getPost.startQuery(1, { initialPageParam: 3 }))
  })

  test('query refs and infinite refs are not interchangeable', () => {
    const [postRef] = api.endpoints.getPost.useStartQuery(1)
    const [feedRef] = api.endpoints.getFeed.useStartInfiniteQuery('a')

    function FeedReader({
      feedRef,
    }: {
      feedRef: TypedInfiniteQueryRef<Post[], string, number>
    }) {
      return useReadQuery(feedRef).data.pages
    }
    FeedReader({ feedRef })
    // @ts-expect-error
    FeedReader({ feedRef: postRef })

    function PostReader({ postRef }: { postRef: TypedQueryRef<Post, number> }) {
      return useReadQuery(postRef).data
    }
    // @ts-expect-error
    PostReader({ postRef: feedRef })
  })
})
