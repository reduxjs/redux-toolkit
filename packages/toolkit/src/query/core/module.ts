/**
 * Note: this file should import all other files for type discovery and declaration merging
 */
import type {
  ActionCreatorWithPayload,
  Dispatch,
  Middleware,
  Reducer,
  ThunkAction,
  ThunkDispatch,
  UnknownAction,
} from '@reduxjs/toolkit'
import { enablePatches } from '../utils/immerImports'
import type { Api, Module } from '../apiTypes'
import type { BaseQueryFn } from '../baseQueryTypes'
import type { InternalSerializeQueryArgs } from '../defaultSerializeQueryArgs'
import type {
  AssertTagTypes,
  EndpointDefinitions,
  InfiniteQueryDefinition,
  MutationDefinition,
  QueryArgFrom,
  QueryArgFromAnyQuery,
  QueryDefinition,
  TagDescription,
} from '../endpointDefinitions'
import {
  isInfiniteQueryDefinition,
  isMutationDefinition,
  isQueryDefinition,
} from '../endpointDefinitions'
import { assertCast, safeAssign } from '../tsHelpers'
import type {
  CombinedState,
  MutationKeys,
  QueryCacheEntry,
  QueryCacheKey,
  QueryKeys,
  ApiRootState,
} from './apiState'
import type {
  BuildInitiateApiEndpointMutation,
  BuildInitiateApiEndpointQuery,
  MutationActionCreatorResult,
  QueryActionCreatorResult,
  InfiniteQueryActionCreatorResult,
  BuildInitiateApiEndpointInfiniteQuery,
} from './buildInitiate'
import { buildInitiate } from './buildInitiate'
import type {
  ReferenceCacheCollection,
  ReferenceCacheLifecycle,
  ReferenceQueryLifecycle,
} from './buildMiddleware'
import { buildMiddleware } from './buildMiddleware'
import type {
  BuildSelectorsApiEndpointInfiniteQuery,
  BuildSelectorsApiEndpointMutation,
  BuildSelectorsApiEndpointQuery,
} from './buildSelectors'
import { buildSelectors } from './buildSelectors'
import type { SliceActions, UpsertEntries } from './buildSlice'
import { buildSlice } from './buildSlice'
import type {
  DehydratedState,
  DehydrateOptions,
  DehydrateCandidate,
  DehydratedQueryEntry,
  HydrateOptions,
} from './buildHydration'
import { buildHydration } from './buildHydration'
import type {
  AllQueryKeys,
  BuildThunksApiEndpointInfiniteQuery,
  BuildThunksApiEndpointMutation,
  BuildThunksApiEndpointQuery,
  PatchQueryDataThunk,
  QueryArgFromAnyQueryDefinition,
  RemoveQueryDataThunk,
  UpdateQueryDataThunk,
  UpsertQueryDataThunk,
} from './buildThunks'
import { buildThunks } from './buildThunks'
import { createSelector as _createSelector } from './rtkImports'
import { onFocus, onFocusLost, onOffline, onOnline } from './setupListeners'
import type { StoreRuntime } from './buildMiddleware/runtime'
import { createStoreRuntime } from './buildMiddleware/runtime'
import { getOrInsertComputed } from '../utils'
import type {
  QueryRefApiEndpointInfiniteQuery,
  QueryRefApiEndpointQuery,
} from './queryRef'
import { createQueryRef, DEFAULT_QUERY_REF_RETAIN_FOR } from './queryRef'
import type { CreateSelectorFunction } from 'reselect'

/**
 * `ifOlderThan` - (default: `false` | `number`) - _number is value in seconds_
 * - If specified, it will only run the query if the difference between `new Date()` and the last `fulfilledTimeStamp` is greater than the given value
 *
 * @overloadSummary
 * `force`
 * - If `force: true`, it will ignore the `ifOlderThan` value if it is set and the query will be run even if it exists in the cache.
 */
export type PrefetchOptions =
  | {
      ifOlderThan?: false | number
    }
  | { force?: boolean }

export const coreModuleName = /* @__PURE__ */ Symbol()
export type CoreModule =
  | typeof coreModuleName
  | ReferenceCacheLifecycle
  | ReferenceQueryLifecycle
  | ReferenceCacheCollection

export type ThunkWithReturnValue<T> = ThunkAction<T, any, any, UnknownAction>

/**
 * Read-only access to what an API's middleware tracks for one store, outside
 * of the Redux state. Returned by `api.util.getMiddlewareState()`.
 */
export interface ApiMiddlewareState {
  /**
   * The number of active subscriptions to a query cache entry, such as
   * `api.queryCacheKey` inside `baseQuery`.
   */
  getSubscriptionCount(queryCacheKey: string): number
}

export interface ApiModules<
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  in out BaseQuery extends BaseQueryFn,
  in out Definitions extends EndpointDefinitions,
  in out ReducerPath extends string,
  in out TagTypes extends string,
> {
  [coreModuleName]: {
    /**
     * This api's reducer should be mounted at `store[api.reducerPath]`.
     *
     * @example
     * ```ts
     * configureStore({
     *   reducer: {
     *     [api.reducerPath]: api.reducer,
     *   },
     *   middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
     * })
     * ```
     */
    reducerPath: ReducerPath
    /**
     * Internal actions not part of the public API. Note: These are subject to change at any given time.
     */
    internalActions: InternalActions
    /**
     *  A standard redux reducer that enables core functionality. Make sure it's included in your store.
     *
     * @example
     * ```ts
     * configureStore({
     *   reducer: {
     *     [api.reducerPath]: api.reducer,
     *   },
     *   middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
     * })
     * ```
     */
    reducer: Reducer<
      CombinedState<Definitions, TagTypes, ReducerPath>,
      UnknownAction
    >
    /**
     * This is a standard redux middleware and is responsible for things like polling, garbage collection and a handful of other things. Make sure it's included in your store.
     *
     * @example
     * ```ts
     * configureStore({
     *   reducer: {
     *     [api.reducerPath]: api.reducer,
     *   },
     *   middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
     * })
     * ```
     */
    middleware: Middleware<
      {},
      ApiRootState<Definitions, string, ReducerPath>,
      ThunkDispatch<any, any, UnknownAction>
    >
    /**
     * A collection of utility thunks for various situations.
     */
    util: ApiUtil<Definitions, ReducerPath, TagTypes>
    /**
     * Endpoints based on the input endpoints provided to `createApi`, containing `select` and `action matchers`.
     */
    endpoints: {
      [K in keyof Definitions]: Definitions[K] extends QueryDefinition<
        any,
        any,
        any,
        any,
        any
      >
        ? ApiEndpointQuery<Definitions[K], Definitions>
        : Definitions[K] extends MutationDefinition<any, any, any, any, any>
          ? ApiEndpointMutation<Definitions[K], Definitions>
          : Definitions[K] extends InfiniteQueryDefinition<
                any,
                any,
                any,
                any,
                any
              >
            ? ApiEndpointInfiniteQuery<Definitions[K], Definitions>
            : never
    }
  }
}

type RunningQueryResult<Definition> =
  Definition extends QueryDefinition<any, any, any, any>
    ? QueryActionCreatorResult<Definition>
    : Definition extends InfiniteQueryDefinition<any, any, any, any, any>
      ? InfiniteQueryActionCreatorResult<Definition>
      : never

/**
 * A collection of utility thunks for various situations.
 */
export type ApiUtil<
  Definitions extends EndpointDefinitions,
  ReducerPath extends string,
  TagTypes extends string,
> = {
  /**
   * A thunk that (if dispatched) will return a specific running query, identified
   * by `endpointName` and `arg`.
   * If that query is not running, dispatching the thunk will result in `undefined`.
   *
   * Can be used to await a specific query triggered in any way,
   * including via hook calls or manually dispatching `initiate` actions.
   *
   * See https://redux-toolkit.js.org/rtk-query/usage/server-side-rendering for details.
   */
  getRunningQueryThunk<EndpointName extends AllQueryKeys<Definitions>>(
    endpointName: EndpointName,
    arg: QueryArgFromAnyQueryDefinition<Definitions, EndpointName>,
  ): ThunkWithReturnValue<
    RunningQueryResult<Definitions[EndpointName]> | undefined
  >

  /**
   * A thunk that (if dispatched) will return a specific running mutation, identified
   * by `endpointName` and `fixedCacheKey` or `requestId`.
   * If that mutation is not running, dispatching the thunk will result in `undefined`.
   *
   * Can be used to await a specific mutation triggered in any way,
   * including via hook trigger functions or manually dispatching `initiate` actions.
   *
   * See https://redux-toolkit.js.org/rtk-query/usage/server-side-rendering for details.
   */
  getRunningMutationThunk<EndpointName extends MutationKeys<Definitions>>(
    endpointName: EndpointName,
    fixedCacheKeyOrRequestId: string,
  ): ThunkWithReturnValue<
    | MutationActionCreatorResult<
        Extract<
          Definitions[EndpointName],
          MutationDefinition<any, any, any, any>
        >
      >
    | undefined
  >

  /**
   * A thunk that refetches one query entry if its last request failed, and
   * otherwise only joins the running request or reads the cached result.
   *
   * Use it from an error boundary's reset handler, so that a Suspense reader
   * that threw the entry's error suspends on a new request instead of
   * throwing the same error again.
   *
   * @example
   * ```ts no-transpile
   * <ErrorBoundary
   *   onReset={() => dispatch(api.util.resetQueryError('getPost', id))}
   * >
   * ```
   */
  resetQueryError<EndpointName extends AllQueryKeys<Definitions>>(
    endpointName: EndpointName,
    arg: QueryArgFromAnyQueryDefinition<Definitions, EndpointName>,
  ): ThunkWithReturnValue<
    | QueryActionCreatorResult<Definitions[EndpointName] & { type: 'query' }>
    | InfiniteQueryActionCreatorResult<
        Definitions[EndpointName] & { type: 'infinitequery' }
      >
  >

  /**
   * A thunk that (if dispatched) will return all running queries.
   *
   * Useful for SSR scenarios to await all running queries triggered in any way,
   * including via hook calls or manually dispatching `initiate` actions.
   *
   * See https://redux-toolkit.js.org/rtk-query/usage/server-side-rendering for details.
   */
  getRunningQueriesThunk(): ThunkWithReturnValue<
    Array<QueryActionCreatorResult<any> | InfiniteQueryActionCreatorResult<any>>
  >

  /**
   * A thunk that (if dispatched) will return all running mutations.
   *
   * Useful for SSR scenarios to await all running mutations triggered in any way,
   * including via hook calls or manually dispatching `initiate` actions.
   *
   * See https://redux-toolkit.js.org/rtk-query/usage/server-side-rendering for details.
   */
  getRunningMutationsThunk(): ThunkWithReturnValue<
    Array<MutationActionCreatorResult<any>>
  >

  /**
   * A thunk that (if dispatched) will return read-only access to the
   * state this API's middleware keeps for the store, or `undefined` if
   * the API's middleware has not been added to that store.
   *
   * This is not part of the Redux state. The returned object reads the
   * middleware's current values on each call.
   *
   * @example
   * ```ts no-transpile
   * const middlewareState = dispatch(api.util.getMiddlewareState())
   * const count = middlewareState?.getSubscriptionCount('getPosts(undefined)')
   * ```
   */
  getMiddlewareState(): ThunkWithReturnValue<ApiMiddlewareState | undefined>

  /**
   * A Redux thunk that can be used to manually trigger pre-fetching of data.
   *
   * The thunk accepts three arguments: the name of the endpoint we are updating (such as `'getPost'`), the appropriate query arg values to construct the desired cache key, and a set of options used to determine if the data actually should be re-fetched based on cache staleness.
   *
   * React Hooks users will most likely never need to use this directly, as the `usePrefetch` hook will dispatch this thunk internally as needed when you call the prefetching function supplied by the hook.
   *
   * Dispatching the thunk returns a promise that resolves once the request finishes, including a request that was already running for the same cache entry. It resolves right away when no request is needed. The promise never rejects; read the cache entry to see whether the request succeeded.
   *
   * For an infinite query endpoint, it fetches the first page if the cache entry has no data. If it has data, a prefetch that runs refetches it the same way the endpoint normally refetches.
   *
   * @example
   *
   * ```ts no-transpile
   * await dispatch(api.util.prefetch('getPosts', undefined, { force: true }))
   * ```
   */
  prefetch<EndpointName extends AllQueryKeys<Definitions>>(
    endpointName: EndpointName,
    arg: QueryArgFromAnyQueryDefinition<Definitions, EndpointName>,
    options?: PrefetchOptions,
  ): ThunkAction<Promise<void>, any, any, UnknownAction>
  /**
   * A Redux thunk action creator that, when dispatched, creates and applies a set of JSON diff/patch objects to the current state. This immediately updates the Redux state with those changes.
   *
   * The thunk action creator accepts three arguments: the name of the endpoint we are updating (such as `'getPost'`), the appropriate query arg values to construct the desired cache key, and an `updateRecipe` callback function. The callback receives an Immer-wrapped `draft` of the current state, and may modify the draft to match the expected results after the mutation completes successfully.
   *
   * The thunk executes _synchronously_, and returns an object containing `{patches: Patch[], inversePatches: Patch[], undo: () => void}`. The `patches` and `inversePatches` are generated using Immer's [`produceWithPatches` method](https://immerjs.github.io/immer/patches).
   *
   * This is typically used as the first step in implementing optimistic updates. The generated `inversePatches` can be used to revert the updates by calling `dispatch(patchQueryData(endpointName, arg, inversePatches))`. Alternatively, the `undo` method can be called directly to achieve the same effect. Pass `undo({ ifUnchanged: true })` to skip reverting if newer data has replaced the patched data.
   *
   * With overlapping updates, a skipped undo may leave changes from a failed mutation in the cache. Invalidate the corresponding tags on error to re-fetch the current server data.
   *
   * Note that the first two arguments (`endpointName` and `arg`) are used to determine which existing cache entry to update. If no existing cache entry is found, the `updateRecipe` callback will not run.
   *
   * @example
   *
   * ```ts
   * const patchCollection = dispatch(
   *   api.util.updateQueryData('getPosts', undefined, (draftPosts) => {
   *     draftPosts.push({ id: 1, name: 'Teddy' })
   *   })
   * )
   * ```
   */
  updateQueryData: UpdateQueryDataThunk<
    Definitions,
    ApiRootState<Definitions, string, ReducerPath>
  >

  /**
   * A Redux thunk action creator that, when dispatched, acts as an artificial API request to upsert a value into the cache.
   *
   * The thunk action creator accepts three arguments: the name of the endpoint we are updating (such as `'getPost'`), the appropriate query arg values to construct the desired cache key, and the data to upsert.
   *
   * If no cache entry for that cache key exists, a cache entry will be created and the data added. If a cache entry already exists, this will _overwrite_ the existing cache entry data.
   *
   * The thunk executes _asynchronously_, and returns a promise that resolves when the store has been updated.
   *
   * The data may also be a promise. A resolved value is written as the entry's data. If the upsert creates the cache entry, the entry stays pending until the promise settles, and a rejection is written as the entry's `error`, as is, without `transformErrorResponse`. An existing entry keeps its status and data while the promise is pending, and stays unchanged if it rejects.
   *
   * If dispatched while an actual request is in progress, both the upsert and request will be handled as soon as they resolve, resulting in a "last result wins" update behavior.
   *
   * @example
   *
   * ```ts
   * await dispatch(
   *   api.util.upsertQueryData('getPost', {id: 1}, {id: 1, text: "Hello!"})
   * )
   * ```
   */
  upsertQueryData: UpsertQueryDataThunk<
    Definitions,
    ApiRootState<Definitions, string, ReducerPath>
  >
  /**
   * A Redux thunk that applies a JSON diff/patch array to the cached data for a given query result. This immediately updates the Redux state with those changes.
   *
   * The thunk accepts three arguments: the name of the endpoint we are updating (such as `'getPost'`), the appropriate query arg values to construct the desired cache key, and a JSON diff/patch array as produced by Immer's `produceWithPatches`.
   *
   * This is typically used as the second step in implementing optimistic updates. If a request fails, the optimistically-applied changes can be reverted by dispatching `patchQueryData` with the `inversePatches` that were generated by `updateQueryData` earlier.
   *
   * In cases where it is desired to simply revert the previous changes, it may be preferable to call the `undo` method returned from dispatching `updateQueryData` instead.
   *
   * @example
   * ```ts
   * const patchCollection = dispatch(
   *   api.util.updateQueryData('getPosts', undefined, (draftPosts) => {
   *     draftPosts.push({ id: 1, name: 'Teddy' })
   *   })
   * )
   *
   * // later
   * dispatch(
   *   api.util.patchQueryData('getPosts', undefined, patchCollection.inversePatches)
   * )
   *
   * // or
   * patchCollection.undo()
   * ```
   */
  patchQueryData: PatchQueryDataThunk<
    Definitions,
    ApiRootState<Definitions, string, ReducerPath>
  >

  /**
   * A Redux thunk that removes one query cache entry. Prefer `invalidateTags`
   * to refetch data, `resetApiState` to clear the whole cache, or a hook's
   * `currentData` to hide data for an old argument.
   *
   * The thunk accepts the endpoint name, the query arg used to build the cache
   * key, and an optional `{ onlyIfUnused }` options object. It returns `true`
   * if an entry was removed.
   *
   * Removing an entry also aborts its running request and clears its removal
   * timer. Hooks still subscribed to the entry go back to a loading state and
   * refetch it. Promises from `initiate()` for a running request resolve with
   * an `AbortError`, and their subscriptions are dropped. Pass
   * `onlyIfUnused: true` to leave entries that still have subscribers alone.
   *
   * @example
   *
   * ```ts
   * dispatch(api.util.removeQueryData('getPost', 1))
   * dispatch(api.util.removeQueryData('getPost', 1, { onlyIfUnused: true }))
   * ```
   */
  removeQueryData: RemoveQueryDataThunk<
    Definitions,
    ApiRootState<Definitions, string, ReducerPath>
  >

  /**
   * A Redux action creator that can be dispatched to manually reset the api state completely. This will immediately remove all existing cache entries, and all queries will be considered 'uninitialized'.
   *
   * @example
   *
   * ```ts
   * dispatch(api.util.resetApiState())
   * ```
   */
  resetApiState: SliceActions['resetApiState']

  /**
   * A Redux action creator that writes values into several query cache entries at once, creating entries that do not exist yet.
   *
   * The optional second argument controls how the write interacts with requests for the same entries. All options default to `false`, which keeps the existing behavior.
   *
   * - `ignoreEarlierFetches`: a fetch that was in flight when the write happened still settles the entry's status, but its data is ignored.
   * - `keepRequestState`: entries that already have a request keep their `status`, `requestId`, `error` and timestamps; only `data` changes.
   * - `keepUnusedDataTimer`: the `keepUnusedDataFor` timer of existing entries is not restarted.
   *
   * @example
   *
   * ```ts
   * dispatch(
   *   api.util.upsertQueryEntries(
   *     [{ endpointName: 'getPost', arg: post.id, value: post }],
   *     { ignoreEarlierFetches: true, keepRequestState: true },
   *   ),
   * )
   * ```
   */
  upsertQueryEntries: UpsertEntries<Definitions>

  /**
   * A thunk that writes the store's query cache entries out as a versioned
   * payload for `api.util.hydrate`, for example to send server-fetched data
   * to the client. Mutations, subscriptions and uninitialized entries are left
   * out. Errors pass through `redactError`, which replaces them by default.
   *
   * `data` is the cached value after `transformResponse`. Cache keys are not
   * written; the client computes them with its own `serializeQueryArgs`.
   *
   * @example
   *
   * ```ts
   * const payload = store.dispatch(
   *   api.util.dehydrate({ includePending: true }),
   * )
   * ```
   */
  dehydrate(
    // The callbacks are spelled out instead of using
    // `DehydrateOptions<Definitions>`: TypeScript measures a generic alias as
    // invariant here, and a typed api would no longer be assignable to
    // `Api<any, {}, any, any>`. The same applies to the return type and to
    // `hydrate`'s options.
    options?: Omit<DehydrateOptions, 'redactError' | 'shouldDehydrateQuery'> & {
      redactError?(
        error: unknown,
        entry: DehydrateCandidate<Definitions>,
      ): unknown
      shouldDehydrateQuery?(entry: DehydrateCandidate<Definitions>): boolean
    },
  ): ThunkWithReturnValue<{
    version: DehydratedState['version']
    reducerPath: ReducerPath
    queries: DehydratedQueryEntry<Definitions>[]
  }>

  /**
   * A thunk that writes a payload from `api.util.dehydrate`, or one written
   * by hand, into the cache. It can be dispatched many times with partial
   * payloads, and hydrating the same entry twice changes nothing.
   *
   * An entry is skipped when the cache already has data at least as new, or
   * when this client is running a request for it. `shouldReplaceEntry`,
   * `ignoreEarlierFetches` and `keepRequestState` change those rules. Fulfilled and rejected
   * entries are written in one batched action. Pending entries start a
   * request that settles with their promise, which `getRunningQueryThunk`
   * returns. `responseSchema` runs on hydrated data unless
   * `skipSchemaValidation` skips it. `providesTags` runs on hydrated entries
   * with `meta` set to `undefined`, because the payload does not carry the
   * server's base query meta.
   *
   * A payload with an unknown `version` or another `reducerPath` is ignored
   * with a warning in development.
   *
   * @example
   *
   * ```ts
   * store.dispatch(api.util.hydrate(payload))
   * ```
   */
  hydrate<Payload extends DehydratedState<Definitions, ReducerPath>>(
    payload: Payload,
    options?: Omit<
      HydrateOptions,
      'shouldHydrateQuery' | 'shouldReplaceEntry'
    > & {
      shouldHydrateQuery?(entry: DehydratedQueryEntry<Definitions>): boolean
      shouldReplaceEntry?(
        incoming: DehydratedQueryEntry<Definitions>,
        existing: QueryCacheEntry<any>,
      ): boolean
    },
  ): ThunkWithReturnValue<void>

  /**
   * A Redux action creator that can be used to manually invalidate cache tags for [automated re-fetching](../../usage/automated-refetching.mdx).
   *
   * The action creator accepts one argument: the cache tags to be invalidated. It returns an action with those tags as a payload, and the corresponding `invalidateTags` action type for the api.
   *
   * Dispatching the result of this action creator will [invalidate](../../usage/automated-refetching.mdx#invalidating-cache-data) the given tags, causing queries to automatically re-fetch if they are subscribed to cache data that [provides](../../usage/automated-refetching.mdx#providing-cache-data) the corresponding tags.
   *
   * The array of tags provided to the action creator should be in one of the following formats, where `TagType` is equal to a string provided to the [`tagTypes`](../createApi.mdx#tagtypes) property of the api:
   *
   * - `[TagType]`
   * - `[{ type: TagType }]`
   * - `[{ type: TagType, id: number | string }]`
   *
   * @example
   *
   * ```ts
   * dispatch(api.util.invalidateTags(['Post']))
   * dispatch(api.util.invalidateTags([{ type: 'Post', id: 1 }]))
   * dispatch(
   *   api.util.invalidateTags([
   *     { type: 'Post', id: 1 },
   *     { type: 'Post', id: 'LIST' },
   *   ])
   * )
   * ```
   */
  invalidateTags: ActionCreatorWithPayload<
    Array<TagDescription<TagTypes> | null | undefined>,
    string
  >

  /**
   * A function to select all `{ endpointName, originalArgs, queryCacheKey }` combinations that would be invalidated by a specific set of tags.
   *
   * Can be used for mutations that want to do optimistic updates instead of invalidating a set of tags, but don't know exactly what they need to update.
   */
  selectInvalidatedBy: (
    state: ApiRootState<Definitions, string, ReducerPath>,
    tags: ReadonlyArray<TagDescription<TagTypes> | null | undefined>,
  ) => Array<{
    endpointName: string
    originalArgs: any
    queryCacheKey: string
  }>

  /**
   * A function to select all arguments currently cached for a given endpoint.
   *
   * Can be used for mutations that want to do optimistic updates instead of invalidating a set of tags, but don't know exactly what they need to update.
   */
  selectCachedArgsForQuery: <QueryName extends AllQueryKeys<Definitions>>(
    state: ApiRootState<Definitions, string, ReducerPath>,
    queryName: QueryName,
  ) => Array<QueryArgFromAnyQuery<Definitions[QueryName]>>

  /**
   * A memoized selector that returns all cache entries for a given query or infinite query endpoint.
   *
   * Each entry contains the query state for that cache entry (`status`, `originalArgs`, `data`, `error`, etc), plus its `queryCacheKey`.
   * Uninitialized entries are not included.
   *
   * @example
   *
   * ```ts
   * const postEntries = api.util.selectEntriesForEndpoint(state, 'getPost')
   * ```
   */
  selectEntriesForEndpoint: <QueryName extends AllQueryKeys<Definitions>>(
    state: ApiRootState<Definitions, string, ReducerPath>,
    queryName: QueryName,
  ) => Array<QueryCacheEntry<Definitions[QueryName]>>

  /**
   * A memoized selector that returns all query and infinite query cache entries for this api.
   *
   * Each entry contains the query state for that cache entry (`status`, `endpointName`, `originalArgs`, `data`, `error`, etc), plus its `queryCacheKey`.
   * Uninitialized entries are not included.
   *
   * @example
   *
   * ```ts
   * const allEntries = api.util.selectAllQueryEntries(state)
   * ```
   */
  selectAllQueryEntries: (
    state: ApiRootState<Definitions, string, ReducerPath>,
  ) => Array<
    [AllQueryKeys<Definitions>] extends [never]
      ? QueryCacheEntry<any>
      : QueryCacheEntry<Definitions[AllQueryKeys<Definitions>]>
  >
}

export interface ApiEndpointQuery<
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  Definition extends QueryDefinition<any, any, any, any, any>,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  Definitions extends EndpointDefinitions,
>
  extends
    BuildThunksApiEndpointQuery<Definition>,
    BuildInitiateApiEndpointQuery<Definition>,
    BuildSelectorsApiEndpointQuery<Definition, Definitions>,
    QueryRefApiEndpointQuery<Definition> {
  name: string
  /**
   * All of these are `undefined` at runtime, purely to be used in TypeScript declarations!
   */
  Types: NonNullable<Definition['Types']>
}

export interface ApiEndpointInfiniteQuery<
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  Definition extends InfiniteQueryDefinition<any, any, any, any, any>,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  Definitions extends EndpointDefinitions,
>
  extends
    BuildThunksApiEndpointInfiniteQuery<Definition>,
    BuildInitiateApiEndpointInfiniteQuery<Definition>,
    BuildSelectorsApiEndpointInfiniteQuery<Definition, Definitions>,
    QueryRefApiEndpointInfiniteQuery<Definition> {
  name: string
  /**
   * All of these are `undefined` at runtime, purely to be used in TypeScript declarations!
   */
  Types: NonNullable<Definition['Types']>
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export interface ApiEndpointMutation<
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  Definition extends MutationDefinition<any, any, any, any, any>,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  Definitions extends EndpointDefinitions,
>
  extends
    BuildThunksApiEndpointMutation<Definition>,
    BuildInitiateApiEndpointMutation<Definition>,
    BuildSelectorsApiEndpointMutation<Definition, Definitions> {
  name: string
  /**
   * All of these are `undefined` at runtime, purely to be used in TypeScript declarations!
   */
  Types: NonNullable<Definition['Types']>
}

export type ListenerActions = {
  /**
   * Will cause the RTK Query middleware to trigger any refetchOnReconnect-related behavior
   * @link https://redux-toolkit.js.org/rtk-query/api/setupListeners
   */
  onOnline: typeof onOnline
  onOffline: typeof onOffline
  /**
   * Will cause the RTK Query middleware to trigger any refetchOnFocus-related behavior
   * @link https://redux-toolkit.js.org/rtk-query/api/setupListeners
   */
  onFocus: typeof onFocus
  onFocusLost: typeof onFocusLost
}

export type InternalActions = SliceActions & ListenerActions

export interface CoreModuleOptions {
  /**
   * A selector creator (usually from `reselect`, or matching the same signature)
   */
  createSelector?: CreateSelectorFunction<any, any, any>
}

/**
 * Creates a module containing the basic redux logic for use with `buildCreateApi`.
 *
 * @example
 * ```ts
 * const createBaseApi = buildCreateApi(coreModule());
 * ```
 */
export const coreModule = ({
  createSelector = _createSelector,
}: CoreModuleOptions = {}): Module<CoreModule> => ({
  name: coreModuleName,
  init(
    api,
    {
      baseQuery,
      tagTypes,
      reducerPath,
      serializeQueryArgs,
      keepUnusedDataFor,
      refetchOnMountOrArgChange,
      refetchOnFocus,
      refetchOnReconnect,
      invalidationBehavior,
      onSchemaFailure,
      catchSchemaFailure,
      skipSchemaValidation,
    },
    context,
  ) {
    enablePatches()

    assertCast<InternalSerializeQueryArgs>(serializeQueryArgs)

    const assertTagType: AssertTagTypes = (tag) => {
      if (
        typeof process !== 'undefined' &&
        process.env.NODE_ENV === 'development'
      ) {
        if (!tagTypes.includes(tag.type as any)) {
          console.error(
            `Tag type '${tag.type}' was used, but not specified in \`tagTypes\`!`,
          )
        }
      }
      return tag
    }

    Object.assign(api, {
      reducerPath,
      endpoints: {},
      internalActions: {
        onOnline,
        onOffline,
        onFocus,
        onFocusLost,
      },
      util: {},
    })

    const selectors = buildSelectors({
      serializeQueryArgs: serializeQueryArgs as any,
      reducerPath,
      createSelector,
    })

    const runtimeMap = new WeakMap<Dispatch, StoreRuntime>()
    // `condition` only receives `getState`, which is the same function the
    // middleware gets for that store
    const runtimeByGetState = new WeakMap<() => unknown, StoreRuntime>()

    const {
      selectInvalidatedBy,
      selectCachedArgsForQuery,
      selectEntriesForEndpoint,
      selectAllQueryEntries,
      buildQuerySelector,
      buildInfiniteQuerySelector,
      buildMutationSelector,
    } = selectors

    safeAssign(api.util, {
      selectInvalidatedBy,
      selectCachedArgsForQuery,
      selectEntriesForEndpoint,
      selectAllQueryEntries,
    })

    const {
      queryThunk,
      infiniteQueryThunk,
      mutationThunk,
      patchQueryData,
      updateQueryData,
      upsertQueryData,
      removeQueryData,
      prefetch,
      buildMatchThunkActions,
    } = buildThunks({
      baseQuery,
      reducerPath,
      context,
      api,
      serializeQueryArgs,
      assertTagType,
      selectors,
      onSchemaFailure,
      catchSchemaFailure,
      skipSchemaValidation,
      getRuntimeForState: (getState) => runtimeByGetState.get(getState),
    })

    const { reducer, actions: sliceActions } = buildSlice({
      context,
      queryThunk,
      infiniteQueryThunk,
      mutationThunk,
      serializeQueryArgs,
      reducerPath,
      assertTagType,
      config: {
        refetchOnFocus,
        refetchOnReconnect,
        refetchOnMountOrArgChange,
        keepUnusedDataFor,
        reducerPath,
        invalidationBehavior,
      },
    })

    safeAssign(api.util, {
      patchQueryData,
      updateQueryData,
      upsertQueryData,
      removeQueryData,
      prefetch,
      resetApiState: sliceActions.resetApiState,
      upsertQueryEntries: sliceActions.cacheEntriesUpserted as any,
    })
    safeAssign(api.internalActions, sliceActions)

    const getRuntime = (dispatch: Dispatch) => runtimeMap.get(dispatch)
    const createRuntime = (dispatch: Dispatch, getState: () => unknown) =>
      getOrInsertComputed(runtimeMap, dispatch, () => {
        const runtime = createStoreRuntime()
        runtime.getState = getState
        runtimeByGetState.set(getState, runtime)
        return runtime
      })
    const getMiddlewareState =
      () =>
      (dispatch: Dispatch): ApiMiddlewareState | undefined => {
        const runtime = getRuntime(dispatch)
        return (
          runtime && {
            getSubscriptionCount: (queryCacheKey) =>
              runtime.queries.get(queryCacheKey)?.subscribers?.size ?? 0,
          }
        )
      }

    const {
      buildInitiateQuery,
      buildInitiateInfiniteQuery,
      buildInitiateMutation,
      buildGetRunningQuery,
      getRunningMutationThunk,
      getRunningMutationsThunk,
      getRunningQueriesThunk,
      getRunningQueryThunk,
    } = buildInitiate({
      queryThunk,
      mutationThunk,
      infiniteQueryThunk,
      api,
      serializeQueryArgs: serializeQueryArgs as any,
      context,
      getRuntime,
    })

    const { dehydrate, hydrate } = buildHydration({
      reducerPath,
      context,
      serializeQueryArgs,
      assertTagType,
      skipSchemaValidation,
      getRuntime,
      selectQueryEntry: (state, queryCacheKey) =>
        selectors.selectQueryEntry(
          state as any,
          queryCacheKey as QueryCacheKey,
        ),
      sliceActions,
      initiateQuery: (endpointName, arg, options) =>
        (api.endpoints[endpointName] as any).initiate(arg, options),
    })

    const resetQueryError =
      (endpointName: string, arg: unknown): ThunkWithReturnValue<unknown> =>
      (dispatch, getState) => {
        const endpoint = (
          api.endpoints as Record<string, ApiEndpointQuery<any, any>>
        )[endpointName]
        const { isError } = endpoint.select(arg)(getState())
        return dispatch(
          endpoint.initiate(arg, { subscribe: false, forceRefetch: isError }),
        )
      }

    safeAssign(api.util, {
      dehydrate: dehydrate as any,
      hydrate: hydrate as any,
      getRunningMutationThunk,
      getRunningMutationsThunk,
      getRunningQueryThunk,
      getRunningQueriesThunk,
      getMiddlewareState,
      resetQueryError: resetQueryError as any,
    })

    const { middleware, actions: middlewareActions } = buildMiddleware({
      reducerPath,
      context,
      queryThunk,
      mutationThunk,
      infiniteQueryThunk,
      api,
      assertTagType,
      selectors,
      getRunningQueryThunk,
      createRuntime,
    })
    safeAssign(api.util, middlewareActions)

    safeAssign(api, { reducer: reducer as any, middleware })

    return {
      name: coreModuleName,
      injectEndpoint(endpointName, definition) {
        const anyApi = api as any as Api<
          any,
          Record<string, any>,
          string,
          string,
          CoreModule
        >
        const endpoint = (anyApi.endpoints[endpointName] ??= {} as any)

        const buildStartQuery =
          (
            initiate: (
              arg: any,
              options: {
                subscribe: false
                retainFor: number
                initialPageParam?: unknown
              },
            ) => ThunkWithReturnValue<{ queryCacheKey: string }>,
          ) =>
          (
            arg: unknown,
            {
              retainFor = DEFAULT_QUERY_REF_RETAIN_FOR,
              initialPageParam,
            }: { retainFor?: number; initialPageParam?: unknown } = {},
          ): ThunkWithReturnValue<any> =>
          (dispatch) => {
            const { queryCacheKey } = dispatch(
              initiate(arg, { subscribe: false, retainFor, initialPageParam }),
            )
            return createQueryRef({
              reducerPath,
              endpointName,
              queryCacheKey: queryCacheKey as QueryCacheKey,
              arg,
              initialPageParam,
            })
          }

        if (isQueryDefinition(definition)) {
          const initiate = buildInitiateQuery(endpointName, definition)
          safeAssign(
            endpoint as ApiEndpointQuery<any, any>,
            {
              name: endpointName,
              select: buildQuerySelector(endpointName, definition),
              initiate,
              startQuery: buildStartQuery(initiate),
              getRunningQuery: buildGetRunningQuery(
                endpointName,
                definition,
              ) as BuildInitiateApiEndpointQuery<any>['getRunningQuery'],
            },
            buildMatchThunkActions(queryThunk, endpointName),
          )
        }
        if (isMutationDefinition(definition)) {
          safeAssign(
            endpoint,
            {
              name: endpointName,
              select: buildMutationSelector(),
              initiate: buildInitiateMutation(endpointName),
            },
            buildMatchThunkActions(mutationThunk, endpointName),
          )
        }
        if (isInfiniteQueryDefinition(definition)) {
          const initiate = buildInitiateInfiniteQuery(endpointName, definition)
          safeAssign(
            endpoint,
            {
              name: endpointName,
              select: buildInfiniteQuerySelector(endpointName, definition),
              initiate,
            },
            buildMatchThunkActions(queryThunk, endpointName),
          )
          safeAssign(endpoint as ApiEndpointInfiniteQuery<any, any>, {
            startQuery: buildStartQuery(initiate),
            getRunningQuery: buildGetRunningQuery(
              endpointName,
              definition,
            ) as BuildInitiateApiEndpointInfiniteQuery<any>['getRunningQuery'],
          })
        }
      },
    }
  },
})
