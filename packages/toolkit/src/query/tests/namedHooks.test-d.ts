import type {
  Api,
  BaseQueryFn,
  CoreModule,
  DefinitionsFromApi,
  EndpointDefinitions,
  InfiniteQueryDefinition,
  MutationDefinition,
  OverrideResultType,
  QueryDefinition,
} from '@reduxjs/toolkit/query'
import type { reactHooksModuleName } from '@reduxjs/toolkit/query/react'
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'

type ReactHooksModule = typeof reactHooksModuleName
type Base = BaseQueryFn<string, unknown, unknown>

type NamedHookKeys<A> = Exclude<Extract<keyof A, `use${string}`>, 'usePrefetch'>

type NamedHookKeysFor<Definitions extends EndpointDefinitions> = NamedHookKeys<
  Api<Base, Definitions, 'api', never, CoreModule | ReactHooksModule>
>

type Q = QueryDefinition<number, Base, never, string, 'api'>
type M = MutationDefinition<number, Base, never, string, 'api'>
type IQ = InfiniteQueryDefinition<number, number, Base, never, string, 'api'>

describe('named hook keys', () => {
  test('one hook name per endpoint kind', () => {
    expectTypeOf<NamedHookKeysFor<{ a: Q; b: M; c: IQ }>>().toEqualTypeOf<
      | 'useAQuery'
      | 'useLazyAQuery'
      | 'useSuspenseAQuery'
      | 'useBMutation'
      | 'useCInfiniteQuery'
      | 'useSuspenseCInfiniteQuery'
    >()
  })

  test('an endpoint typed as a union of definition kinds gets no named hook', () => {
    expectTypeOf<NamedHookKeysFor<{ a: Q | M; b: Q }>>().toEqualTypeOf<
      'useBQuery' | 'useLazyBQuery' | 'useSuspenseBQuery'
    >()
  })

  test('an endpoint typed as any gets every named hook', () => {
    expectTypeOf<NamedHookKeysFor<{ a: any }>>().toEqualTypeOf<
      | 'useAQuery'
      | 'useLazyAQuery'
      | 'useSuspenseAQuery'
      | 'useAMutation'
      | 'useAInfiniteQuery'
      | 'useSuspenseAInfiniteQuery'
    >()
  })

  test('the EndpointDefinitions index signature produces no named hooks', () => {
    expectTypeOf<NamedHookKeysFor<EndpointDefinitions>>().toBeNever()
  })

  test('injectEndpoints and enhanceEndpoints keep named hooks in sync', () => {
    const api = createApi({
      baseQuery: fetchBaseQuery({ baseUrl: '/' }),
      endpoints: (build) => ({
        getA: build.query<string, number>({ query: (n) => `a/${n}` }),
        setA: build.mutation<string, number>({ query: (n) => `a/${n}` }),
      }),
    })

    const injected = api.injectEndpoints({
      endpoints: (build) => ({
        getB: build.query<number, string>({ query: (s) => `b/${s}` }),
        getPages: build.infiniteQuery<number[], string, number>({
          query: ({ pageParam }) => `pages/${pageParam}`,
          infiniteQueryOptions: {
            initialPageParam: 0,
            getNextPageParam: (_last, _all, lastParam) => lastParam + 1,
          },
        }),
      }),
    })

    type Definitions = DefinitionsFromApi<typeof injected>
    type UpdatedDefinitions = Omit<Definitions, 'getA'> & {
      getA: OverrideResultType<Definitions['getA'], number>
    }

    const enhanced = injected.enhanceEndpoints<never, UpdatedDefinitions>({
      endpoints: {
        getA: {
          transformResponse: (response: string) => response.length,
        },
      },
    })

    expectTypeOf<NamedHookKeys<typeof injected>>().toEqualTypeOf<
      | 'useGetAQuery'
      | 'useLazyGetAQuery'
      | 'useSuspenseGetAQuery'
      | 'useSetAMutation'
      | 'useGetBQuery'
      | 'useLazyGetBQuery'
      | 'useSuspenseGetBQuery'
      | 'useGetPagesInfiniteQuery'
      | 'useSuspenseGetPagesInfiniteQuery'
    >()
    expectTypeOf<NamedHookKeys<typeof enhanced>>().toEqualTypeOf<
      NamedHookKeys<typeof injected>
    >()

    expectTypeOf(injected.useGetBQuery).not.toBeAny()
    expectTypeOf(injected.useLazyGetBQuery).not.toBeAny()
    expectTypeOf(injected.useGetPagesInfiniteQuery).not.toBeAny()
    expectTypeOf(enhanced.useGetAQuery).not.toBeAny()
    expectTypeOf(enhanced.useSetAMutation).not.toBeAny()

    expectTypeOf(injected.useGetBQuery).toEqualTypeOf(
      injected.endpoints.getB.useQuery,
    )
    expectTypeOf(injected.useLazyGetBQuery).toEqualTypeOf(
      injected.endpoints.getB.useLazyQuery,
    )
    expectTypeOf(injected.useGetPagesInfiniteQuery).toEqualTypeOf(
      injected.endpoints.getPages.useInfiniteQuery,
    )
    expectTypeOf(injected.useSuspenseGetBQuery).not.toBeAny()
    expectTypeOf(injected.useSuspenseGetPagesInfiniteQuery).not.toBeAny()
    expectTypeOf(injected.useSuspenseGetBQuery).toEqualTypeOf(
      injected.endpoints.getB.useSuspenseQuery,
    )
    // `toEqualTypeOf` on the whole overloaded infinite hook hits TS2589
    // (excessively deep) on TS 5.6-5.8 and on TS nightly, so check assignability both ways instead.
    const namedSuspenseInfinite: typeof injected.endpoints.getPages.useSuspenseInfiniteQuery =
      injected.useSuspenseGetPagesInfiniteQuery
    const endpointSuspenseInfinite: typeof injected.useSuspenseGetPagesInfiniteQuery =
      injected.endpoints.getPages.useSuspenseInfiniteQuery
    expectTypeOf(namedSuspenseInfinite).not.toBeAny()
    expectTypeOf(endpointSuspenseInfinite).not.toBeAny()
    expectTypeOf(
      injected.useSuspenseGetPagesInfiniteQuery('a').data.pages,
    ).toEqualTypeOf<number[][]>()
    expectTypeOf(enhanced.useSuspenseGetAQuery(1).data).toEqualTypeOf<number>()
    expectTypeOf(enhanced.useGetAQuery).toEqualTypeOf(
      enhanced.endpoints.getA.useQuery,
    )
    expectTypeOf(enhanced.useGetAQuery(1).data).toEqualTypeOf<
      number | undefined
    >()
    expectTypeOf(enhanced.useSetAMutation).toEqualTypeOf(
      enhanced.endpoints.setA.useMutation,
    )
  })
})
