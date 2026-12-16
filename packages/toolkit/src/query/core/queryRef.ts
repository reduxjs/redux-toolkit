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

const queryRefKey: unique symbol = /* @__PURE__ */ Symbol.for(
  '@reduxjs/toolkit/query/queryRef',
) as any

declare const queryRefTypes: unique symbol

/** @internal */
export interface QueryRefInternals {
  api: object
  endpointName: string
  queryCacheKey: QueryCacheKey
  arg: unknown
  /** Infinite queries only: used if the reader has to start the request. */
  initialPageParam?: unknown
}

/**
 * An opaque reference to one query cache entry, created by
 * `api.endpoints.myEndpoint.startQuery(arg)` or the `useStartQuery` hook.
 *
 * Pass it to `useReadQuery` below a `<Suspense>` boundary to read the
 * entry's data. The ref holds no data itself: the reader always reads the
 * current value from the store, so refetches show up without a new ref.
 */
export interface QueryRef<D extends QueryDefinition<any, any, any, any, any>> {
  /** The endpoint this ref reads from. */
  readonly endpointName: string
  /** The cache key of the entry this ref reads from. */
  readonly queryCacheKey: QueryCacheKey
  /** @internal */
  readonly [queryRefKey]: QueryRefInternals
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
> {
  /** The endpoint this ref reads from. */
  readonly endpointName: string
  /** The cache key of the entry this ref reads from. */
  readonly queryCacheKey: QueryCacheKey
  /** @internal */
  readonly [queryRefKey]: QueryRefInternals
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
export function createQueryRef(internals: QueryRefInternals): QueryRef<any> {
  return Object.freeze({
    endpointName: internals.endpointName,
    queryCacheKey: internals.queryCacheKey,
    [queryRefKey]: internals,
  }) as QueryRef<any>
}

/** @internal */
// Takes `unknown` because the React entry point checks refs whose types may
// come from a different copy of the core types (for example the built
// package), and because `useReadQuery` validates its argument at runtime.
export function getQueryRefInternals(
  ref: unknown,
): QueryRefInternals | undefined {
  return typeof ref === 'object' && ref !== null
    ? (ref as { [queryRefKey]?: QueryRefInternals })[queryRefKey]
    : undefined
}
