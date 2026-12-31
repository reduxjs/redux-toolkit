import type {
  DehydratedQueryEntry,
  DehydratedQueryResult,
  DehydratedState,
  DehydratedStateFromApi,
  DehydrateCandidate,
  DefinitionsFromApi,
  DehydrateOptions,
  HydrateOptions,
} from '@reduxjs/toolkit/query'
import {
  createApi,
  dehydrate,
  fakeBaseQuery,
  hydrate,
} from '@reduxjs/toolkit/query'
import {
  createApi as createReactApi,
  hydrate as hydrateFromReactEntry,
} from '@reduxjs/toolkit/query/react'
import { configureStore } from '@reduxjs/toolkit'

describe('type tests', () => {
  type Post = { id: number; title: string }

  const api = createApi({
    baseQuery: fakeBaseQuery(),
    endpoints: (build) => ({
      getPost: build.query<Post, number>({
        queryFn: (id) => ({ data: { id, title: '' } }),
      }),
      getCount: build.query<number, void>({
        queryFn: () => ({ data: 1 }),
      }),
      addPost: build.mutation<Post, string>({
        queryFn: (title) => ({ data: { id: 1, title } }),
      }),
    }),
  })

  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (gDM) => gDM().concat(api.middleware),
  })

  type Definitions = DefinitionsFromApi<typeof api>
  type Payload = DehydratedStateFromApi<typeof api>
  type Entry = Payload['queries'][number]

  test('dehydrate returns a payload typed for the api', () => {
    const payload = store.dispatch(dehydrate(api))

    expectTypeOf(payload).toEqualTypeOf<DehydratedState<Definitions, 'api'>>()
    expectTypeOf(payload.version).toEqualTypeOf<1>()
    expectTypeOf(payload.reducerPath).toEqualTypeOf<'api'>()

    store.dispatch(hydrate(api, payload))
  })

  test('types are inferred from React and injected apis', () => {
    expectTypeOf(hydrateFromReactEntry).toEqualTypeOf<typeof hydrate>()

    const reactApi = createReactApi({
      reducerPath: 'reactApi',
      baseQuery: fakeBaseQuery(),
      endpoints: () => ({}),
    }).injectEndpoints({
      endpoints: (build) => ({
        getPost: build.query<Post, number>({
          queryFn: (id) => ({ data: { id, title: '' } }),
        }),
      }),
    })
    const payload = store.dispatch(dehydrate(reactApi))
    expectTypeOf(payload).toEqualTypeOf<
      DehydratedStateFromApi<typeof reactApi>
    >()
    expectTypeOf(payload.queries[0].endpointName).toEqualTypeOf<'getPost'>()

    store.dispatch(hydrate(reactApi, payload))
    // @ts-expect-error
    store.dispatch(hydrate(api, payload))
  })

  test('objects that are not an api are rejected', () => {
    // @ts-expect-error
    dehydrate({ reducerPath: 'api' })
    // @ts-expect-error
    dehydrate(store)
    // @ts-expect-error
    dehydrate(api.endpoints)
  })

  test('entries are discriminated by endpoint and status', () => {
    expectTypeOf<Entry['endpointName']>().toEqualTypeOf<
      'getPost' | 'getCount'
    >()
    expectTypeOf<Entry['status']>().toEqualTypeOf<
      'fulfilled' | 'rejected' | 'pending'
    >()

    const entry = {} as Entry
    if (entry.endpointName === 'getPost') {
      expectTypeOf(entry.originalArgs).toEqualTypeOf<number>()
      if (entry.status === 'fulfilled') {
        expectTypeOf(entry.data).toEqualTypeOf<Post>()
        expectTypeOf(entry.fulfilledTimeStamp).toEqualTypeOf<
          number | undefined
        >()
      }
      if (entry.status === 'rejected') {
        expectTypeOf(entry.error).toBeUnknown()
        expectTypeOf(entry.data).toEqualTypeOf<Post | undefined>()
      }
      if (entry.status === 'pending') {
        expectTypeOf(entry.promise).toEqualTypeOf<
          PromiseLike<DehydratedQueryResult<Post>>
        >()
      }
    }
  })

  test('hydrate accepts hand-written payloads and checks them', () => {
    store.dispatch(
      hydrate(api, {
        version: 1,
        reducerPath: 'api',
        queries: [
          {
            endpointName: 'getPost',
            originalArgs: 1,
            status: 'fulfilled',
            data: { id: 1, title: 'a' },
          },
          {
            endpointName: 'getCount',
            originalArgs: undefined,
            status: 'pending',
            promise: Promise.resolve({ data: 2 }),
          },
          {
            endpointName: 'getPost',
            originalArgs: 2,
            status: 'rejected',
            error: { status: 500 },
          },
        ],
      }),
    )

    store.dispatch(
      hydrate(api, {
        version: 1,
        reducerPath: 'api',
        queries: [
          {
            endpointName: 'getPost',
            // @ts-expect-error
            originalArgs: '1',
            status: 'fulfilled',
            data: { id: 1, title: 'a' },
          },
        ],
      }),
    )

    store.dispatch(
      hydrate(api, {
        version: 1,
        reducerPath: 'api',
        queries: [
          {
            endpointName: 'getPost',
            originalArgs: 1,
            status: 'fulfilled',
            // @ts-expect-error
            data: { id: '1', title: 'a' },
          },
        ],
      }),
    )

    store.dispatch(
      hydrate(api, {
        version: 1,
        reducerPath: 'api',
        queries: [
          {
            // @ts-expect-error
            endpointName: 'addPost',
            originalArgs: 1,
            status: 'fulfilled',
            data: { id: 1, title: 'a' },
          },
        ],
      }),
    )

    store.dispatch(
      // @ts-expect-error
      hydrate(api, { version: 1, reducerPath: 'other', queries: [] }),
    )

    store.dispatch(
      // @ts-expect-error
      hydrate(api, { version: 2, reducerPath: 'api', queries: [] }),
    )
  })

  test('the public types match the api helpers', () => {
    expectTypeOf<Payload>().toEqualTypeOf<DehydratedState<Definitions, 'api'>>()
    expectTypeOf<DehydratedStateFromApi<typeof api>>().toEqualTypeOf<Payload>()
    expectTypeOf<Entry>().toEqualTypeOf<DehydratedQueryEntry<Definitions>>()

    expectTypeOf<DehydratedQueryEntry['endpointName']>().toBeString()
    expectTypeOf<DehydratedState['reducerPath']>().toBeString()
  })

  test('options', () => {
    const dehydrateOptions: DehydrateOptions = {
      includePending: true,
      redactError(error, entry) {
        expectTypeOf(error).toBeUnknown()
        expectTypeOf(entry).toEqualTypeOf<DehydrateCandidate>()
        expectTypeOf(entry.status).toEqualTypeOf<
          'fulfilled' | 'rejected' | 'pending'
        >()
        return { message: 'failed' }
      },
      shouldDehydrateQuery: (entry) => entry.endpointName !== 'getCount',
    }
    store.dispatch(dehydrate(api, dehydrateOptions))

    const hydrateOptions: HydrateOptions = {
      runLifecycles: true,
      retainFor: 60,
      shouldHydrateQuery: (entry) => entry.status !== 'pending',
    }
    store.dispatch(hydrate(api, store.dispatch(dehydrate(api)), hydrateOptions))

    // @ts-expect-error
    store.dispatch(dehydrate(api, { includePending: 'yes' }))
  })

  test('callbacks passed inline get entries typed for the api', () => {
    store.dispatch(
      dehydrate(api, {
        redactError(error, entry) {
          expectTypeOf(entry.endpointName).toEqualTypeOf<
            'getPost' | 'getCount'
          >()
          if (entry.endpointName === 'getPost') {
            expectTypeOf(entry.originalArgs).toEqualTypeOf<number>()
          }
          return error
        },
        shouldDehydrateQuery: (entry) =>
          // @ts-expect-error
          entry.endpointName !== 'getPostt',
      }),
    )
    store.dispatch(
      hydrate(api, store.dispatch(dehydrate(api)), {
        shouldHydrateQuery(entry) {
          if (
            entry.endpointName === 'getPost' &&
            entry.status === 'fulfilled'
          ) {
            expectTypeOf(entry.data).toEqualTypeOf<Post>()
          }
          return true
        },
      }),
    )

    expectTypeOf<
      DehydrateCandidate<Definitions>['endpointName']
    >().toEqualTypeOf<'getPost' | 'getCount'>()
    expectTypeOf<DehydrateCandidate['endpointName']>().toBeString()
    store.dispatch(
      hydrate(api, store.dispatch(dehydrate(api)), {
        // @ts-expect-error
        retainFor: '30',
      }),
    )
  })

  test('options for entries the client already has', () => {
    store.dispatch(
      hydrate(api, store.dispatch(dehydrate(api)), {
        ignoreEarlierFetches: true,
        keepRequestState: true,
        shouldReplaceEntry(incoming, existing) {
          expectTypeOf(incoming).toEqualTypeOf<Entry>()
          expectTypeOf(existing.endpointName).toBeString()
          expectTypeOf(existing.fulfilledTimeStamp).toEqualTypeOf<
            number | undefined
          >()
          return true
        },
      }),
    )

    const hydrateOptions: HydrateOptions = {
      shouldReplaceEntry: (incoming, existing) =>
        incoming.endpointName === existing.endpointName,
    }
    store.dispatch(hydrate(api, store.dispatch(dehydrate(api)), hydrateOptions))

    store.dispatch(
      hydrate(api, store.dispatch(dehydrate(api)), {
        // @ts-expect-error
        ignoreEarlierFetches: 'yes',
      }),
    )
    store.dispatch(
      hydrate(api, store.dispatch(dehydrate(api)), {
        // @ts-expect-error
        shouldReplaceEntry: () => 'yes',
      }),
    )
  })
})
