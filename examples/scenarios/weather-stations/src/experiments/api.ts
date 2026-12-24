import { configureStore } from '@reduxjs/toolkit'
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { API_URL } from '../config'

type LogPage = { lines: string[]; next: string }
type Search = { text: string; region?: string }

export const experimentsApi = createApi({
  reducerPath: 'experimentsApi',
  baseQuery: fetchBaseQuery({ baseUrl: API_URL }),
  endpoints: (build) => ({
    noArgument: build.query<string[], void>({
      queryFn: () => ({ data: ['ok'] }),
    }),
    withArgument: build.query<string, string>({
      queryFn: (id) => ({ data: id }),
    }),
    failed: build.query<string, string>({
      queryFn: () => ({ error: { status: 500, data: 'internal detail' } }),
    }),
    failedNoArgument: build.query<string, void>({
      queryFn: () => ({ error: { status: 500, data: 'internal detail' } }),
    }),
    thrown: build.query<string, string>({
      queryFn: () => {
        throw new TypeError('internal detail')
      },
    }),
    optionalFilter: build.query<string, Search>({
      queryFn: ({ text }) => ({ data: text }),
    }),
    undefinedField: build.query<{ name: string; region?: string }, string>({
      queryFn: (name) => ({ data: { name, region: undefined } }),
    }),
    nullData: build.query<null, string>({
      queryFn: () => ({ data: null }),
    }),
    dateData: build.query<{ at: Date }, string>({
      queryFn: () => ({ data: { at: new Date(0) } }),
    }),
    log: build.infiniteQuery<LogPage, void, string | undefined>({
      query: ({ pageParam }) => ({ url: 'log', params: { cursor: pageParam } }),
      infiniteQueryOptions: {
        initialPageParam: undefined,
        getNextPageParam: (lastPage) => lastPage.next,
      },
    }),
  }),
})

export const makeExperimentStore = () =>
  configureStore({
    reducer: { [experimentsApi.reducerPath]: experimentsApi.reducer },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false }).concat(
        experimentsApi.middleware,
      ),
  })

type Store = ReturnType<typeof makeExperimentStore>
const { endpoints } = experimentsApi

/** One settled query per case, to see which payloads Next accepts. */
export const cases: Record<string, (store: Store) => PromiseLike<unknown>> = {
  'no-argument': (s) => s.dispatch(endpoints.noArgument.initiate()),
  'with-argument': (s) => s.dispatch(endpoints.withArgument.initiate('a')),
  failed: (s) => s.dispatch(endpoints.failed.initiate('a')),
  'failed-no-argument': (s) =>
    s.dispatch(endpoints.failedNoArgument.initiate()),
  thrown: (s) => s.dispatch(endpoints.thrown.initiate('a')),
  'optional-filter': (s) =>
    s.dispatch(
      endpoints.optionalFilter.initiate({ text: 'a', region: undefined }),
    ),
  'undefined-field': (s) => s.dispatch(endpoints.undefinedField.initiate('a')),
  'null-data': (s) => s.dispatch(endpoints.nullData.initiate('a')),
  'date-data': (s) => s.dispatch(endpoints.dateData.initiate('a')),
  'infinite-undefined-param': (s) => s.dispatch(endpoints.log.initiate()),
}
