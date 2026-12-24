import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type {
  BuildDetails,
  BuildFilters,
  BuildLog,
  BuildPage,
  TestResults,
} from './types.ts'

export const api = createApi({
  baseQuery: fetchBaseQuery({ baseUrl: '/api' }),
  tagTypes: ['Build'],
  endpoints: (build) => ({
    getBuilds: build.infiniteQuery<BuildPage, BuildFilters, number>({
      infiniteQueryOptions: {
        initialPageParam: 0,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
      },
      query: ({ queryArg, pageParam }) => ({
        url: '/builds',
        params: {
          status: queryArg.status || undefined,
          branch: queryArg.branch || undefined,
          q: queryArg.q || undefined,
          cursor: pageParam,
        },
      }),
      providesTags: (result) =>
        result?.pages.flatMap((page) =>
          page.builds.map(({ id }) => ({ type: 'Build' as const, id })),
        ) ?? [],
    }),
    getBuild: build.query<BuildDetails, string>({
      query: (id) => `/builds/${id}`,
      providesTags: (_result, _error, id) => [{ type: 'Build', id }],
    }),
    getTestResults: build.query<TestResults, string>({
      query: (id) => `/builds/${id}/tests`,
      providesTags: (_result, _error, id) => [{ type: 'Build', id }],
    }),
    getBuildLog: build.query<BuildLog, string>({
      query: (id) => `/builds/${id}/log`,
      providesTags: (_result, _error, id) => [{ type: 'Build', id }],
    }),
    rerunBuild: build.mutation<{ id: string }, string>({
      query: (id) => ({ url: `/builds/${id}/rerun`, method: 'POST' }),
      invalidatesTags: (_result, error, id) =>
        error ? [] : [{ type: 'Build', id }],
    }),
  }),
})
