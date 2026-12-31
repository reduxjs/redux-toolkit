import type { InfiniteData } from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  skipToken,
} from '@reduxjs/toolkit/query/react'

interface Post {
  id: number
  title: string
}

const api = createApi({
  baseQuery: fakeBaseQuery<{ message: string }>(),
  endpoints: (build) => ({
    getPost: build.query<Post, number>({
      queryFn: () => ({ data: { id: 1, title: '' } }),
    }),
    getFeed: build.infiniteQuery<Post[], string, number>({
      infiniteQueryOptions: {
        initialPageParam: 0,
        getNextPageParam: (_lastPage, _allPages, lastPageParam) =>
          lastPageParam + 1,
      },
      queryFn: () => ({ data: [] }),
    }),
    updatePost: build.mutation<Post, Post>({
      queryFn: (post) => ({ data: post }),
    }),
  }),
})

describe('type tests', () => {
  test('data is not undefined for a plain arg', () => {
    const result = api.endpoints.getPost.useSuspenseQuery(1)
    expectTypeOf(result.data).toEqualTypeOf<Post>()
    expectTypeOf(result.refetch).toBeFunction()

    const named = api.useSuspenseGetPostQuery(1, {
      retainFor: 60,
      pollingInterval: 1000,
    })
    expectTypeOf(named.data).toEqualTypeOf<Post>()
  })

  test('data stays defined in every state the result can be in', () => {
    const result = api.endpoints.getPost.useSuspenseQuery(1)
    if (!result.isSuccess && !result.isError) {
      // Refetching after a failed background refetch
      expectTypeOf(result.isFetching).toEqualTypeOf<true>()
      expectTypeOf(result.data).toEqualTypeOf<Post>()
    }

    const infinite = api.useSuspenseGetFeedInfiniteQuery('a')
    if (!infinite.isSuccess && !infinite.isError) {
      expectTypeOf(infinite.isFetching).toEqualTypeOf<true>()
      expectTypeOf(infinite.data).toEqualTypeOf<InfiniteData<Post[], number>>()
    }
  })

  test('only skipToken allows undefined data', () => {
    const skipped = api.useSuspenseGetPostQuery(skipToken)
    expectTypeOf(skipped.data).toEqualTypeOf<Post | undefined>()

    const maybeSkipped = api.useSuspenseGetPostQuery(
      Math.random() > 0.5 ? 1 : skipToken,
    )
    expectTypeOf(maybeSkipped.data).toEqualTypeOf<Post | undefined>()

    // @ts-expect-error
    api.useSuspenseGetPostQuery(1, { skip: true })
    // @ts-expect-error
    api.endpoints.getFeed.useSuspenseInfiniteQuery('a', { skip: true })
  })

  test('invalid options and args are rejected', () => {
    // @ts-expect-error
    api.useSuspenseGetPostQuery('1')
    // @ts-expect-error
    api.useSuspenseGetPostQuery(1, { retainFor: '30' })
  })

  test('infinite query data is not undefined', () => {
    const result = api.useSuspenseGetFeedInfiniteQuery('a')
    expectTypeOf(result.data).toEqualTypeOf<InfiniteData<Post[], number>>()
    expectTypeOf(result.fetchNextPage).toBeFunction()
    expectTypeOf(
      api.endpoints.getFeed.useSuspenseInfiniteQuery('a', {
        initialPageParam: 3,
      }).data.pageParams,
    ).toEqualTypeOf<number[]>()

    const endpointResult =
      api.endpoints.getFeed.useSuspenseInfiniteQuery(skipToken)
    expectTypeOf(endpointResult.data).toEqualTypeOf<
      InfiniteData<Post[], number> | undefined
    >()
  })

  test('mutations do not get Suspense hooks', () => {
    // @ts-expect-error
    api.useSuspenseUpdatePostMutation
    // @ts-expect-error
    api.useSuspenseUpdatePostQuery
  })

  test('resetQueryError accepts query and infinite query endpoints', () => {
    api.util.resetQueryError('getPost', 1)
    api.util.resetQueryError('getFeed', 'a')
    // @ts-expect-error
    api.util.resetQueryError('updatePost', { id: 1, title: '' })
    // @ts-expect-error
    api.util.resetQueryError('getPost', 'a')
  })
})
