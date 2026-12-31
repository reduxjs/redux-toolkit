import type { ThunkAction, UnknownAction } from '@reduxjs/toolkit'
import type {
  InfiniteQueryArgFrom,
  InfiniteQueryDefinition,
  PageParamFrom,
  QueryArgFrom,
  QueryDefinition,
  ResultTypeFrom,
} from '../endpointDefinitions'
import type { InfiniteData, QueryCacheKey } from './apiState'

declare const queryRefTypes: unique symbol

/**
 * Internal `initiate` and `startQuery` option: a request ID. If the entry
 * still holds the settled result of that request, no request is sent, even
 * if the result is an error or the call would otherwise force a refetch.
 *
 * Uses `Symbol.for` because the `query/react` build bundles its own copy of
 * this file.
 */
export const reuseRequestSymbol =
  /* @__PURE__ */ Symbol.for('RTKQ/reuseRequest')

/**
 * The data a query ref carries. A ref is plain data, so it survives
 * serialization (for example, a router loader result sent from the server
 * to the client). The reader finds the API through its own store.
 */
interface QueryRefFields {
  /** Marks the object as a query ref. */
  readonly $$rtkqQueryRef: 1
  /** The `reducerPath` of the API this ref reads from. */
  readonly reducerPath: string
  /** The endpoint this ref reads from. */
  readonly endpointName: string
  /**
   * The cache key of the entry this ref reads from. Informational: the
   * reader computes the key from `arg`.
   */
  readonly queryCacheKey: QueryCacheKey
  /** @internal */
  readonly arg: unknown
  /**
   * Infinite queries only: used if the reader has to start the request.
   * @internal
   */
  readonly initialPageParam?: unknown
}

/** @internal */
export type QueryRefInternals = Omit<QueryRefFields, '$$rtkqQueryRef'>

/**
 * An opaque reference to one query cache entry, created by
 * `api.endpoints.myEndpoint.startQuery(arg)` or the `useStartQuery` hook.
 *
 * Pass it to `useReadQuery` below a `<Suspense>` boundary to read the
 * entry's data. The ref holds no data itself: the reader always reads the
 * current value from the store, so refetches show up without a new ref.
 * A ref is plain data and can be serialized, as long as the query arg can.
 */
export interface QueryRef<
  D extends QueryDefinition<any, any, any, any, any>,
> extends QueryRefFields {
  /**
   * Type-only. `undefined` at runtime.
   * @internal
   */
  readonly [queryRefTypes]?: {
    kind: 'query'
    arg: QueryArgFrom<D>
    result: ResultTypeFrom<D>
  }
}

/**
 * The infinite query version of `QueryRef`, created by
 * `api.endpoints.myEndpoint.startQuery(arg)` or the `useStartInfiniteQuery`
 * hook on an infinite query endpoint.
 */
export interface InfiniteQueryRef<
  D extends InfiniteQueryDefinition<any, any, any, any, any>,
> extends QueryRefFields {
  /**
   * Type-only. `undefined` at runtime.
   * @internal
   */
  readonly [queryRefTypes]?: {
    kind: 'infinitequery'
    arg: InfiniteQueryArgFrom<D>
    result: InfiniteData<ResultTypeFrom<D>, PageParamFrom<D>>
  }
}
/**
 * A query ref typed from a result and query arg instead of a definition.
 */
export type TypedQueryRef<ResultType, QueryArg> = QueryRef<
  QueryDefinition<QueryArg, any, string, ResultType, string>
>

/**
 * An infinite query ref typed from a result, query arg and page param
 * instead of a definition.
 */
export type TypedInfiniteQueryRef<ResultType, QueryArg, PageParam> =
  InfiniteQueryRef<
    InfiniteQueryDefinition<QueryArg, PageParam, any, string, ResultType>
  >

export type StartQueryOptions = {
  /**
   * How long, in seconds, to keep the entry after its request settles if no
   * component subscribes to it. A reader that mounts in time subscribes
   * and keeps it from then on.
   *
   * Defaults to `30`.
   */
  retainFor?: number
}

export type QueryRefApiEndpointQuery<
  Definition extends QueryDefinition<any, any, any, any, any>,
> = {
  /**
   * A thunk that starts the request for `arg` (unless the entry already has
   * data or a running request) and returns a `QueryRef` for it. Pass the
   * ref to `useReadQuery` below a `<Suspense>` boundary to read the data.
   *
   * The entry is kept for `retainFor` seconds after its request settles.
   * If no reader subscribes by then, the normal cache lifetime rules
   * remove it.
   *
   * @example
   * ```ts no-transpile
   * const postRef = store.dispatch(api.endpoints.getPost.startQuery(id))
   * // later, below a Suspense boundary:
   * const { data } = useReadQuery(postRef)
   * ```
   */
  startQuery: (
    arg: QueryArgFrom<Definition>,
    options?: StartQueryOptions,
  ) => ThunkAction<QueryRef<Definition>, any, any, UnknownAction>
}

export type StartInfiniteQueryOptions<
  Definition extends InfiniteQueryDefinition<any, any, any, any, any>,
> = StartQueryOptions & {
  /**
   * The page param for the first page, if the request has to start. Defaults
   * to the endpoint's `initialPageParam`.
   */
  initialPageParam?: PageParamFrom<Definition>
}

export type QueryRefApiEndpointInfiniteQuery<
  Definition extends InfiniteQueryDefinition<any, any, any, any, any>,
> = {
  /**
   * A thunk that starts the request for the first page of `arg` (unless
   * the entry already has data or a running request) and returns an
   * `InfiniteQueryRef` for it. Pass the ref to `useReadQuery` below a
   * `<Suspense>` boundary to read the pages.
   *
   * The entry is kept for `retainFor` seconds after its request settles.
   * If no reader subscribes by then, the normal cache lifetime rules
   * remove it.
   */
  startQuery: (
    arg: InfiniteQueryArgFrom<Definition>,
    options?: StartInfiniteQueryOptions<Definition>,
  ) => ThunkAction<InfiniteQueryRef<Definition>, any, any, UnknownAction>
}

export const DEFAULT_QUERY_REF_RETAIN_FOR = 30

/** @internal */
export function createQueryRef({
  reducerPath,
  endpointName,
  queryCacheKey,
  arg,
  initialPageParam,
}: QueryRefInternals): QueryRef<any> {
  return Object.freeze({
    $$rtkqQueryRef: 1,
    reducerPath,
    endpointName,
    queryCacheKey,
    arg,
    ...(initialPageParam !== undefined && { initialPageParam }),
  }) as QueryRef<any>
}

/** @internal */
// Takes `unknown` because `useReadQuery` validates its argument at runtime,
// and refs may come from a different copy of the types or from
// deserialized data.
export function getQueryRefInternals(
  ref: unknown,
): QueryRefInternals | undefined {
  if (
    typeof ref === 'object' &&
    ref !== null &&
    (ref as Partial<QueryRefFields>).$$rtkqQueryRef === 1 &&
    typeof (ref as QueryRefFields).reducerPath === 'string' &&
    typeof (ref as QueryRefFields).endpointName === 'string'
  ) {
    return ref as QueryRefInternals
  }
  return undefined
}

const RESOLVE_QUERY_REF_API = '@@rtkq/resolveQueryRefApi'

/**
 * @internal
 * Dispatched by `useReadQuery` to find the API a ref belongs to in the
 * reader's own store. The API middleware with a matching `reducerPath`
 * returns its `api` instead of passing the action on. If no middleware
 * matches, `dispatch` returns the action itself.
 */
export const resolveQueryRefApi = (reducerPath: string) => ({
  type: RESOLVE_QUERY_REF_API,
  payload: reducerPath,
})

/** @internal */
export const isResolveQueryRefApi = (action: {
  type: unknown
}): action is ReturnType<typeof resolveQueryRefApi> =>
  action.type === RESOLVE_QUERY_REF_API
