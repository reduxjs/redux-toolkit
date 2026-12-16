import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit'
import type {
  ApiEndpointInfiniteQuery,
  InfiniteData,
  InfiniteQueryArgFrom,
  InfiniteQueryDefinition,
  InfiniteQueryRef,
  PageParamFrom,
  QueryArgFrom,
  QueryDefinition,
  QueryRef,
  ResultTypeFrom,
  SkipToken,
  TSHelpersId,
  TSHelpersOverride,
} from '@reduxjs/toolkit/query'
import { getQueryRefInternals } from '../core/queryRef'
import type {
  UseInfiniteQueryStateDefaultResult,
  UseInfiniteQuerySubscriptionOptions,
  UseInfiniteQuerySubscriptionResult,
  UseQueryStateDefaultResult,
  UseQuerySubscriptionOptions,
  UseQuerySubscriptionResult,
} from './buildHooks'
import { reactUse, useMemo, useRef } from './reactImports'
import { skipToken } from './rtkqImports'
import { useStableQueryArgs } from './useSerializedStableValue'
import { useShallowStableValue } from './useShallowStableValue'

export type UseStartQueryOptions<
  D extends QueryDefinition<any, any, any, any>,
> = Omit<UseQuerySubscriptionOptions<D>, 'skip'> & {
  /**
   * How long, in seconds, to keep the entry after its request settles if
   * the component never mounts (for example, a render React discards).
   * Once the component mounts, its subscription keeps the entry.
   *
   * Defaults to `30`.
   */
  retainFor?: number
}

export type UseStartQueryResult<
  D extends QueryDefinition<any, any, any, any>,
  Ref extends QueryRef<D> | undefined = QueryRef<D>,
> = [queryRef: Ref, subscription: UseQuerySubscriptionResult<D>]

/**
 * A React hook that starts the request for `arg` and subscribes to its cache
 * entry like `useQuerySubscription`, without reading the data. It returns a
 * `QueryRef` to pass to `useReadQuery` in a component below a `<Suspense>`
 * boundary. This component does not suspend or re-render when the data
 * arrives.
 *
 * The request starts during render, so that a reader rendered in the same
 * pass can suspend on it. Pass `skipToken` as the arg to skip the query; the
 * ref is then `undefined`.
 */
export type UseStartQuery<D extends QueryDefinition<any, any, any, any>> = {
  (
    arg: QueryArgFrom<D>,
    options?: UseStartQueryOptions<D>,
  ): UseStartQueryResult<D>
  (
    arg: QueryArgFrom<D> | SkipToken,
    options?: UseStartQueryOptions<D>,
  ): UseStartQueryResult<D, QueryRef<D> | undefined>
}

export type UseStartInfiniteQueryOptions<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
> = Omit<UseInfiniteQuerySubscriptionOptions<D>, 'skip'> & {
  /**
   * How long, in seconds, to keep the entry after its request settles if
   * the component never mounts (for example, a render React discards).
   * Once the component mounts, its subscription keeps the entry.
   *
   * Defaults to `30`.
   */
  retainFor?: number
}

export type UseStartInfiniteQueryResult<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
  Ref extends InfiniteQueryRef<D> | undefined = InfiniteQueryRef<D>,
> = [
  queryRef: Ref,
  subscription: Pick<
    UseInfiniteQuerySubscriptionResult<D>,
    'refetch' | 'fetchNextPage' | 'fetchPreviousPage'
  >,
]

/**
 * The infinite query version of `useStartQuery`. It starts the request for
 * the first page of `arg`, subscribes to the cache entry, and returns an
 * `InfiniteQueryRef` to pass to `useReadQuery` below a `<Suspense>`
 * boundary.
 */
export type UseStartInfiniteQuery<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
> = {
  (
    arg: InfiniteQueryArgFrom<D>,
    options?: UseStartInfiniteQueryOptions<D>,
  ): UseStartInfiniteQueryResult<D>
  (
    arg: InfiniteQueryArgFrom<D> | SkipToken,
    options?: UseStartInfiniteQueryOptions<D>,
  ): UseStartInfiniteQueryResult<D, InfiniteQueryRef<D> | undefined>
}

export type UseReadQueryResult<D extends QueryDefinition<any, any, any, any>> =
  TSHelpersId<
    | TSHelpersOverride<
        Extract<UseQueryStateDefaultResult<D>, { isSuccess: true }>,
        { currentData: ResultTypeFrom<D> }
      >
    | TSHelpersOverride<
        Extract<UseQueryStateDefaultResult<D>, { isError: true }>,
        { data: ResultTypeFrom<D>; currentData: ResultTypeFrom<D> }
      >
    // Refetching after a failed background refetch: the entry keeps its data
    // and error, and is neither `isSuccess` nor `isError` until it settles.
    | TSHelpersOverride<
        Extract<UseQueryStateDefaultResult<D>, { isError: true }>,
        {
          data: ResultTypeFrom<D>
          currentData: ResultTypeFrom<D>
          isError: false
          isSuccess: false
          isLoading: false
          isFetching: true
        }
      >
  > &
    UseQuerySubscriptionResult<D>

type InfiniteDataFrom<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
> = InfiniteData<ResultTypeFrom<D>, PageParamFrom<D>>

export type UseReadInfiniteQueryResult<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
> = TSHelpersId<
  | TSHelpersOverride<
      Extract<UseInfiniteQueryStateDefaultResult<D>, { isSuccess: true }>,
      { currentData: InfiniteDataFrom<D> }
    >
  | TSHelpersOverride<
      Extract<UseInfiniteQueryStateDefaultResult<D>, { isError: true }>,
      { data: InfiniteDataFrom<D>; currentData: InfiniteDataFrom<D> }
    >
  | TSHelpersOverride<
      Extract<UseInfiniteQueryStateDefaultResult<D>, { isError: true }>,
      {
        data: InfiniteDataFrom<D>
        currentData: InfiniteDataFrom<D>
        isError: false
        isSuccess: false
        isLoading: false
        isFetching: true
      }
    >
> &
  Pick<
    UseInfiniteQuerySubscriptionResult<D>,
    'refetch' | 'fetchNextPage' | 'fetchPreviousPage'
  >

/**
 * A React hook that reads the cache entry a `QueryRef` or
 * `InfiniteQueryRef` points to. Render it
 * below a `<Suspense>` boundary.
 *
 * - While the entry has no data, the component suspends.
 * - When the request failed and the entry has no data, it throws the error
 *   to the nearest error boundary. Dispatch `api.util.resetQueryError` from
 *   the boundary's reset handler to retry.
 * - Once it has data, it re-renders on refetches and cache updates like
 *   `useQueryState`, and `data` is always defined.
 *
 * The component subscribes to the entry while it is mounted. For an
 * infinite query, `fetchNextPage` and `fetchPreviousPage` do not suspend:
 * the pages already loaded stay on screen while `isFetchingNextPage` or
 * `isFetchingPreviousPage` is `true`.
 */
export type UseReadQuery = {
  <D extends QueryDefinition<any, any, any, any>>(
    queryRef: QueryRef<D>,
  ): UseReadQueryResult<D>
  <D extends InfiniteQueryDefinition<any, any, any, any, any>>(
    queryRef: InfiniteQueryRef<D>,
  ): UseReadInfiniteQueryResult<D>
}

const DEFAULT_RETAIN_FOR = 30

/**
 * Thrown when React resumes a suspended `useReadQuery` but the cache entry
 * still has no data, for example because it was removed while the
 * component was suspended.
 */
export class SuspenseResolvedWithoutDataError extends Error {
  constructor(public endpointName: string) {
    super(
      `useReadQuery for "${endpointName}": the request settled but the cache entry has no data`,
    )
    this.name = 'SuspenseResolvedWithoutDataError'
  }
}

// React 19's `use()` is called on every render that reads data. For data
// the reader waited on, the call gets the same promise it suspended on, so
// React sees the thenable it already tracked. For data that was already in
// the cache, it gets a thenable that is marked as fulfilled, so React
// returns without suspending.
const dataThenables = new WeakMap<object, PromiseLike<unknown>>()
const trackedRequests = new WeakSet<PromiseLike<unknown>>()

const canBeWeakMapKey = (value: unknown): value is object =>
  (typeof value === 'object' && value !== null) || typeof value === 'function'

function getSettledThenable(data: unknown): PromiseLike<unknown> {
  const existing = canBeWeakMapKey(data) ? dataThenables.get(data) : undefined
  if (existing) return existing
  const thenable = Object.assign(Promise.resolve(data), {
    status: 'fulfilled' as const,
    value: data,
  })
  if (canBeWeakMapKey(data)) dataThenables.set(data, thenable)
  return thenable
}

type SubscriptionHook = (
  arg: any,
  options: {
    refetchOnMountOrArgChange?: boolean | number
    initialPageParam?: unknown
  },
) => {
  refetch: unknown
  fetchNextPage?: unknown
  fetchPreviousPage?: unknown
}

type QueryStateHook = (arg: any) => {
  isError: boolean
  isFetching: boolean
  error?: unknown
  currentData?: unknown
}

type QueryRefDispatchHook = () => ThunkDispatch<any, any, UnknownAction>

// The React hooks module records each api's `useDispatch`, so that
// `useReadQuery` can start a request with the store the api's hooks use.
// The reader finds everything else on `api.endpoints`.
const queryRefDispatchHooks = new WeakMap<object, QueryRefDispatchHook>()

export function registerQueryRefDispatch(
  api: object,
  useDispatch: QueryRefDispatchHook,
) {
  queryRefDispatchHooks.set(api, useDispatch)
}

type QueryRefEndpoint = ApiEndpointInfiniteQuery<
  InfiniteQueryDefinition<any, any, any, any, any>,
  any
> & {
  useQuerySubscription?: SubscriptionHook
  useQueryState?: QueryStateHook
  useInfiniteQuerySubscription?: SubscriptionHook
  useInfiniteQueryState?: QueryStateHook
}

/**
 * Builds `useStartQuery` (or `useStartInfiniteQuery`) for one endpoint.
 * Query and infinite query endpoints share the code; they differ in the
 * subscription hook passed in, and in `initialPageParam`.
 */
export function buildStartQueryHook({
  api,
  endpointName,
  useDispatch,
  useSubscription,
}: {
  api: object & { endpoints: Record<string, unknown> }
  endpointName: string
  useDispatch: QueryRefDispatchHook
  useSubscription: SubscriptionHook
}) {
  return (
    arg: unknown,
    {
      retainFor = DEFAULT_RETAIN_FOR,
      ...subscriptionOptions
    }: { retainFor?: number; initialPageParam?: unknown } = {},
  ) => {
    const dispatch = useDispatch()
    // Both endpoint types have `startQuery`; the infinite query version also
    // accepts `initialPageParam`.
    const endpoint = api.endpoints[endpointName] as QueryRefEndpoint
    const stableArg = useStableQueryArgs(arg)
    const initialPageParam = useShallowStableValue(
      subscriptionOptions.initialPageParam,
    )

    // Starting the request here instead of in an effect lets a reader in the
    // same render suspend on it. `retainFor` keeps the entry if this render
    // never commits; once it commits, the subscription below keeps it.
    const queryRef = useMemo(
      () =>
        stableArg === skipToken
          ? undefined
          : dispatch(
              endpoint.startQuery(stableArg, { retainFor, initialPageParam }),
            ),
      [dispatch, endpoint, stableArg, retainFor, initialPageParam],
    )

    const { refetch, fetchNextPage, fetchPreviousPage } = useSubscription(
      arg,
      subscriptionOptions,
    )

    return useMemo(
      () => [
        queryRef,
        fetchNextPage
          ? { refetch, fetchNextPage, fetchPreviousPage }
          : { refetch },
      ],
      [queryRef, refetch, fetchNextPage, fetchPreviousPage],
    )
  }
}

export const useReadQuery: UseReadQuery = (
  queryRef: QueryRef<any> | InfiniteQueryRef<any>,
) => {
  const internals = getQueryRefInternals(queryRef)
  if (!internals) {
    throw new Error(
      'useReadQuery expects a query ref from `useStartQuery` or `api.endpoints.myEndpoint.startQuery`',
    )
  }
  const { api, endpointName, arg, initialPageParam } = internals
  const endpoint = (api as { endpoints: Record<string, QueryRefEndpoint> })
    .endpoints[endpointName]
  // A reader's hooks belong to one endpoint, and query and infinite query
  // readers call different hooks, so the endpoint can't change between
  // renders of the same component.
  const readerEndpoint = useRef(endpoint)
  if (readerEndpoint.current !== endpoint) {
    throw new Error(
      `useReadQuery received a ref for endpoint "${endpointName}" after reading a different endpoint. Give the reader a \`key\` that changes with the endpoint.`,
    )
  }
  const useDispatch = queryRefDispatchHooks.get(api)
  const useSubscription =
    endpoint.useInfiniteQuerySubscription ?? endpoint.useQuerySubscription
  const useState = endpoint.useInfiniteQueryState ?? endpoint.useQueryState
  if (!useDispatch || !useSubscription || !useState) {
    throw new Error(
      `useReadQuery: the API for endpoint "${endpointName}" was not created with the React hooks module`,
    )
  }

  const dispatch = useDispatch()
  // The ref's creator decides when to refetch. The reader only holds a
  // subscription so the entry stays while it is mounted. For infinite
  // queries, the reader's `fetchNextPage` and `fetchPreviousPage` come from
  // this subscription.
  const { refetch, fetchNextPage, fetchPreviousPage } = useSubscription(arg, {
    refetchOnMountOrArgChange: false,
    initialPageParam,
  })
  const result = useState(arg)

  if (
    result.isError &&
    result.currentData === undefined &&
    !result.isFetching
  ) {
    throw result.error
  }

  if (result.currentData !== undefined) {
    reactUse?.(getSettledThenable(result.currentData))
    return (
      fetchNextPage
        ? { ...result, refetch, fetchNextPage, fetchPreviousPage }
        : { ...result, refetch }
    ) as never
  }

  let promise: PromiseLike<{ data?: unknown }> | undefined = dispatch(
    endpoint.getRunningQuery(arg),
  )
  if (!promise) {
    // The entry was removed before this reader rendered, for example
    // because the ref was read after its retention ran out.
    dispatch(
      endpoint.initiate(arg, {
        subscribe: false,
        retainFor: DEFAULT_RETAIN_FOR,
        initialPageParam,
      }),
    )
    promise = dispatch(endpoint.getRunningQuery(arg))
    if (!promise) throw new SuspenseResolvedWithoutDataError(endpointName)
  }

  if (!reactUse) throw promise

  if (!trackedRequests.has(promise)) {
    trackedRequests.add(promise)
    const requestPromise = promise
    // The promise resolves with the entry state right after the request
    // settles, so its `data` is the object the next render reads.
    requestPromise.then(
      ({ data }) => {
        if (canBeWeakMapKey(data)) dataThenables.set(data, requestPromise)
      },
      () => {},
    )
  }
  reactUse(promise)
  throw new SuspenseResolvedWithoutDataError(endpointName)
}
