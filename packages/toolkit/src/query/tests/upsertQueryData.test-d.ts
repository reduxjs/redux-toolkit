import type { InfiniteData } from '@reduxjs/toolkit/query'
import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'

describe('type tests', () => {
  type Post = { id: number; title: string }

  const api = createApi({
    baseQuery: fakeBaseQuery(),
    endpoints: (build) => ({
      getPost: build.query<Post, number>({
        queryFn: (id) => ({ data: { id, title: '' } }),
      }),
      getPosts: build.infiniteQuery<Post[], void, number>({
        queryFn: () => ({ data: [] }),
        infiniteQueryOptions: {
          initialPageParam: 0,
          getNextPageParam: (_lastPage, _allPages, lastPageParam) =>
            lastPageParam + 1,
        },
      }),
    }),
  })

  test('accepts a value or a promise of the data', () => {
    api.util.upsertQueryData('getPost', 1, { id: 1, title: 'value' })
    api.util.upsertQueryData(
      'getPost',
      1,
      Promise.resolve({ id: 1, title: 'promise' }),
    )

    const pages: InfiniteData<Post[], number> = { pages: [], pageParams: [] }
    api.util.upsertQueryData('getPosts', undefined, pages)
    api.util.upsertQueryData('getPosts', undefined, Promise.resolve(pages))
  })

  test('rejects the wrong data type', () => {
    // @ts-expect-error
    api.util.upsertQueryData('getPost', 1, { id: '1', title: 'value' })

    api.util.upsertQueryData(
      'getPost',
      1,
      // @ts-expect-error
      Promise.resolve({ id: '1', title: 'promise' }),
    )

    // @ts-expect-error
    api.util.upsertQueryData('getPosts', undefined, Promise.resolve([]))
  })
})
