import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit'
import type {
  ApiEndpointInfiniteQuery,
  BaseQueryFn,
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
import { getQueryRefInternals, resolveQueryRefApi } from '../core/queryRef'
import type {
  UseInfiniteQueryHookResult,
  UseInfiniteQueryStateDefaultResult,
  UseInfiniteQuerySubscriptionOptions,
  UseInfiniteQuerySubscriptionResult,
  UseQueryHookResult,
  UseQueryStateDefaultResult,
  UseQuerySubscriptionOptions,
  UseQuerySubscriptionResult,
} from './buildHooks'
import { reactUse, useEffect, useMemo, useRef } from './reactImports'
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

/**
 * The options of `useSuspenseQuery`, which are the same as `useStartQuery`'s.
 */
export type UseSuspenseQueryOptions<
  D extends QueryDefinition<any, any, any, any>,
> = UseStartQueryOptions<D>

/**
 * A React hook that starts the request for `arg` and reads its cache entry
 * in the same component. It suspends while the entry has no data, throws the
 * error to the nearest error boundary when the request failed and the entry
 * has no data, and otherwise returns the same result as `useReadQuery`.
 *
 * Because the component suspends before it mounts, the entry is kept by
 * `retainFor` until it does. Several `useSuspenseQuery` calls in one component,
 * or in a component and its children, start their requests one after another.
 * To start them together, call `useStartQuery` above the `<Suspense>` boundary
 * and `useReadQuery` below it.
 *
 * Pass `skipToken` as the arg to skip the query; the result is then the
 * uninitialized query state and `data` is `undefined`.
 */
export type UseSuspenseQuery<D extends QueryDefinition<any, any, any, any>> = {
  (
    arg: QueryArgFrom<D>,
    options?: UseSuspenseQueryOptions<D>,
  ): UseReadQueryResult<D>
  (
    arg: QueryArgFrom<D> | SkipToken,
    options?: UseSuspenseQueryOptions<D>,
  ): UseReadQueryResult<D> | UseQueryHookResult<D>
}

export type TypedUseSuspenseQuery<
  ResultType,
  QueryArg,
  BaseQuery extends BaseQueryFn,
> = UseSuspenseQuery<
  QueryDefinition<QueryArg, BaseQuery, string, ResultType, string>
>

/**
 * The options of `useSuspenseInfiniteQuery`, which are the same as
 * `useStartInfiniteQuery`'s.
 */
export type UseSuspenseInfiniteQueryOptions<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
> = UseStartInfiniteQueryOptions<D>

/**
 * The infinite query version of `useSuspenseQuery`. Only the first page
 * suspends: `fetchNextPage` and `fetchPreviousPage` keep the loaded pages on
 * screen.
 */
export type UseSuspenseInfiniteQuery<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
> = {
  (
    arg: InfiniteQueryArgFrom<D>,
    options?: UseSuspenseInfiniteQueryOptions<D>,
  ): UseReadInfiniteQueryResult<D>
  (
    arg: InfiniteQueryArgFrom<D> | SkipToken,
    options?: UseSuspenseInfiniteQueryOptions<D>,
  ): UseReadInfiniteQueryResult<D> | UseInfiniteQueryHookResult<D>
}

export type TypedUseSuspenseInfiniteQuery<
  ResultType,
  QueryArg,
  PageParam,
  BaseQuery extends BaseQueryFn,
> = UseSuspenseInfiniteQuery<
  InfiniteQueryDefinition<
    QueryArg,
    PageParam,
    BaseQuery,
    string,
    ResultType,
    string
  >
>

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
// The longest `retainFor` each running request was joined with.
const retainedRequests = new WeakMap<PromiseLike<unknown>, number>()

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
    skip?: boolean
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

// A ref only names its API's `reducerPath`. The React hooks module records
// the `useDispatch` hook each `reducerPath` uses, so `useReadQuery` can reach
// the right store (including one in a custom context). The store's API
// middleware then hands over the API itself.
const queryRefDispatchHooks = new Map<string, Set<QueryRefDispatchHook>>()

export function registerQueryRefDispatch(
  reducerPath: string,
  useDispatch: QueryRefDispatchHook,
) {
  let hooks = queryRefDispatchHooks.get(reducerPath)
  if (!hooks) queryRefDispatchHooks.set(reducerPath, (hooks = new Set()))
  hooks.add(useDispatch)
}

const resolvedApis = new WeakMap<
  object,
  Map<string, { endpoints: Record<string, QueryRefEndpoint> }>
>()

function resolveApi(
  dispatch: ThunkDispatch<any, any, UnknownAction>,
  reducerPath: string,
) {
  let apis = resolvedApis.get(dispatch)
  if (!apis) resolvedApis.set(dispatch, (apis = new Map()))
  let api = apis.get(reducerPath)
  if (!api) {
    const result: unknown = dispatch(resolveQueryRefApi(reducerPath))
    if (
      typeof result === 'object' &&
      result !== null &&
      'endpoints' in result
    ) {
      api = result as { endpoints: Record<string, QueryRefEndpoint> }
      apis.set(reducerPath, api)
    }
  }
  return api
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

// The refs from renders that have not committed, by request ID.
const uncommittedRefsByStore = new WeakMap<
  object,
  Map<string | undefined, InfiniteQueryRef<any>>
>()

function getUncommittedRefs(dispatch: object) {
  let refs = uncommittedRefsByStore.get(dispatch)
  if (!refs) uncommittedRefsByStore.set(dispatch, (refs = new Map()))
  return refs
}

const selectEntry = (
  dispatch: ReturnType<QueryRefDispatchHook>,
  endpoint: QueryRefEndpoint,
  arg: unknown,
) => dispatch((_, getState) => endpoint.select(arg)(getState()))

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
    //
    // React discards this memo when a suspended render never commits, and
    // `startQuery` refetches an entry that failed without data. A request
    // that failed before its render committed gives back the same ref, so
    // the reader throws the error instead of waiting for another request.
    const queryRef = useMemo(() => {
      if (stableArg === skipToken) return undefined
      const uncommittedRefs = getUncommittedRefs(dispatch)
      const { isError, data, requestId } = selectEntry(
        dispatch,
        endpoint,
        stableArg,
      )
      const failedRef =
        isError && data === undefined && uncommittedRefs.get(requestId)
      if (failedRef) return failedRef
      const newRef = dispatch(
        endpoint.startQuery(stableArg, { retainFor, initialPageParam }),
      )
      uncommittedRefs.set(
        selectEntry(dispatch, endpoint, stableArg).requestId,
        newRef,
      )
      return newRef
    }, [dispatch, endpoint, stableArg, retainFor, initialPageParam])

    // Runs before the subscription's effect, which can start a new request.
    // A component that mounts after this one committed retries the failure.
    useEffect(() => {
      getUncommittedRefs(dispatch).delete(
        selectEntry(dispatch, endpoint, stableArg).requestId,
      )
    }, [dispatch, endpoint, stableArg, queryRef])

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

/**
 * Builds `useSuspenseQuery` (or `useSuspenseInfiniteQuery`) for one
 * endpoint: the endpoint's subscription and state hooks plus the same read
 * decision `useReadQuery` makes, so the request starts in the component that
 * suspends on it.
 */
export function buildSuspenseQueryHook({
  api,
  endpointName,
  useDispatch,
  useSubscription,
  useState,
}: {
  api: object & { endpoints: Record<string, unknown> }
  endpointName: string
  useDispatch: QueryRefDispatchHook
  useSubscription: SubscriptionHook
  useState: QueryStateHook
}) {
  return (
    arg: unknown,
    {
      retainFor = DEFAULT_RETAIN_FOR,
      ...subscriptionOptions
    }: { retainFor?: number; initialPageParam?: unknown } = {},
  ) => {
    const dispatch = useDispatch()
    const endpoint = api.endpoints[endpointName] as QueryRefEndpoint
    // There is no `skip` option, since a skipped query has no data to
    // suspend on. Only `skipToken` skips.
    const subscription = useSubscription(arg, {
      ...subscriptionOptions,
      skip: false,
    })
    const result = useState(arg)
    if (arg === skipToken) return withSubscription(result, subscription)
    return readEntry({
      dispatch,
      endpoint,
      endpointName,
      arg,
      initialPageParam: subscriptionOptions.initialPageParam,
      retainFor,
      subscription,
      result,
    })
  }
}

function withSubscription(
  result: object,
  { refetch, fetchNextPage, fetchPreviousPage }: ReturnType<SubscriptionHook>,
) {
  return fetchNextPage
    ? { ...result, refetch, fetchNextPage, fetchPreviousPage }
    : { ...result, refetch }
}

/**
 * The read decision shared by `useReadQuery` and `useSuspenseQuery`. It
 * returns the result when the entry has data, throws the error when the
 * request failed without data, and otherwise starts or joins the request and
 * suspends on it.
 */
function readEntry({
  dispatch,
  endpoint,
  endpointName,
  arg,
  initialPageParam,
  retainFor,
  subscription,
  result,
}: {
  dispatch: ThunkDispatch<any, any, UnknownAction>
  endpoint: QueryRefEndpoint
  endpointName: string
  arg: unknown
  initialPageParam: unknown
  retainFor: number
  subscription: ReturnType<SubscriptionHook>
  result: ReturnType<QueryStateHook>
}): unknown {
  // Checked before starting a request: `initiate` refetches an entry that
  // failed without data, and a render that never commits would retry it on
  // every attempt.
  if (
    result.isError &&
    result.currentData === undefined &&
    !result.isFetching
  ) {
    throw result.error
  }

  if (result.currentData !== undefined) {
    reactUse?.(getSettledThenable(result.currentData))
    return withSubscription(result, subscription)
  }

  let promise: PromiseLike<{ data?: unknown }> | undefined = dispatch(
    endpoint.getRunningQuery(arg),
  )
  // `initiate` starts the request if the entry is missing (never started,
  // or removed after its retention ran out). For a running request it only
  // adds `retainFor`, so the entry is kept until this component mounts.
  // Each request is joined once: joining dispatches an action that is not
  // auto-batched, which would flush pending store notifications during
  // render on every suspended attempt.
  if (!promise || (retainedRequests.get(promise) ?? 0) < retainFor) {
    dispatch(
      endpoint.initiate(arg, { subscribe: false, retainFor, initialPageParam }),
    )
    promise = dispatch(endpoint.getRunningQuery(arg))
    if (!promise) throw new SuspenseResolvedWithoutDataError(endpointName)
    retainedRequests.set(
      promise,
      Math.max(retainedRequests.get(promise) ?? 0, retainFor),
    )
  }
  const requestPromise = promise

  if (!reactUse) throw requestPromise

  if (!trackedRequests.has(requestPromise)) {
    trackedRequests.add(requestPromise)
    // The promise resolves with the entry state right after the request
    // settles, so its `data` is the object the next render reads.
    requestPromise.then(
      ({ data }) => {
        if (canBeWeakMapKey(data)) dataThenables.set(data, requestPromise)
      },
      () => {},
    )
  }
  reactUse(requestPromise)
  throw new SuspenseResolvedWithoutDataError(endpointName)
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
  const { reducerPath, endpointName, arg, initialPageParam } = internals
  const dispatchHooks = queryRefDispatchHooks.get(reducerPath)
  if (!dispatchHooks) {
    throw new Error(
      `useReadQuery: no API with reducerPath "${reducerPath}" was created with the React hooks module`,
    )
  }
  if (dispatchHooks.size > 1) {
    throw new Error(
      `useReadQuery: APIs with reducerPath "${reducerPath}" use different useDispatch hooks, so the reader can't tell which store to read from. Give each API its own reducerPath.`,
    )
  }
  const [useDispatch] = dispatchHooks
  const dispatch = useDispatch()
  const api = resolveApi(dispatch, reducerPath)
  const endpoint = api?.endpoints[endpointName]
  // A reader's hooks belong to one endpoint, and query and infinite query
  // readers call different hooks, so the endpoint can't change between
  // renders of the same component.
  const readerEndpoint = useRef(endpoint)
  if (!endpoint) {
    throw new Error(
      api
        ? `useReadQuery: the API at reducerPath "${reducerPath}" has no endpoint "${endpointName}"`
        : `useReadQuery: the store has no API middleware for reducerPath "${reducerPath}"`,
    )
  }
  if (readerEndpoint.current !== endpoint) {
    throw new Error(
      `useReadQuery received a ref for endpoint "${endpointName}" after reading a different endpoint. Give the reader a key that changes with the endpoint.`,
    )
  }
  const useSubscription =
    endpoint.useInfiniteQuerySubscription ?? endpoint.useQuerySubscription
  const useState = endpoint.useInfiniteQueryState ?? endpoint.useQueryState
  if (!useSubscription || !useState) {
    throw new Error(
      `useReadQuery: the API for endpoint "${endpointName}" was not created with the React hooks module`,
    )
  }
  // The ref's creator decides when to refetch. The reader only holds a
  // subscription so the entry stays while it is mounted. For infinite
  // queries, the reader's `fetchNextPage` and `fetchPreviousPage` come from
  // this subscription.
  const subscription = useSubscription(arg, {
    refetchOnMountOrArgChange: false,
    initialPageParam,
  })
  const result = useState(arg)
  return readEntry({
    dispatch,
    endpoint,
    endpointName,
    arg,
    initialPageParam,
    retainFor: DEFAULT_RETAIN_FOR,
    subscription,
    result,
  }) as never
}
