import type {
  ThunkAction,
  ThunkDispatch,
  UnknownAction,
} from '@reduxjs/toolkit'
import type { Api, ApiLike } from '../apiTypes'
import type { QueryReturnValue } from '../baseQueryTypes'
import type {
  EndpointDefinitions,
  FullTagDescription,
  ResultDescription,
} from '../endpointDefinitions'
import {
  calculateProvidedBy,
  ENDPOINT_QUERY,
  isAnyQueryDefinition,
  isInfiniteQueryDefinition,
} from '../endpointDefinitions'
import { HandledError } from '../HandledError'
import { NamedSchemaError, shouldSkip } from '../standardSchema'
import { noop } from '../utils/noop'
import { getApiInternals } from './apiInternals'
import type { InfiniteData, QueryCacheEntry, QuerySubState } from './apiState'
import {
  STATUS_FULFILLED,
  STATUS_PENDING,
  STATUS_REJECTED,
  STATUS_UNINITIALIZED,
} from './apiState'
import {
  forceQueryFnSymbol,
  hydrateLifecyclesSymbol,
  startReasonSymbol,
} from './buildInitiate'
import { findRunningRequest } from './buildMiddleware/runtime'
import type { ProcessedHydratedEntry, SliceActions } from './buildSlice'
import type {
  AllQueryKeys,
  DataFromAnyQueryDefinition,
  QueryArgFromAnyQueryDefinition,
  QueryThunkArg,
} from './buildThunks'
import { isThenable } from './buildThunks'
import type { ApiEndpointQuery } from './module'

/** The only payload version `hydrate` accepts. */
export const DEHYDRATED_STATE_VERSION = 1

/**
 * How a pending dehydrated request settled. Dehydrated promises resolve to
 * this instead of rejecting when the request fails, so a failed request
 * reaches the client as an error entry. A rejected promise means the request
 * was aborted, and `hydrate` drops the entry.
 */
export type DehydratedQueryResult<Data = unknown> =
  | { data: Data; error?: undefined }
  | { error: unknown; data?: undefined }

type DehydratedQueryEntryFor<
  Definitions extends EndpointDefinitions,
  EndpointName extends AllQueryKeys<Definitions>,
> = EndpointName extends unknown
  ? {
      endpointName: EndpointName
      originalArgs: QueryArgFromAnyQueryDefinition<Definitions, EndpointName>
      /**
       * When the request for this entry started. Used to decide whether the
       * entry is newer than what the client has. Defaults to the time of the
       * `hydrate` call.
       */
      startedTimeStamp?: number
    } & (
      | {
          status: 'fulfilled'
          /** The cached value, after `transformResponse`. */
          data: DataFromAnyQueryDefinition<Definitions, EndpointName>
          /**
           * When the request for this entry finished. Defaults to
           * `startedTimeStamp`, then to the time of the `hydrate` call.
           */
          fulfilledTimeStamp?: number
        }
      | {
          status: 'rejected'
          /** The error. `dehydrate` replaces it with `redactError`'s result. */
          error: unknown
          /** Data from an earlier successful request, if there was one. */
          data?: DataFromAnyQueryDefinition<Definitions, EndpointName>
        }
      | {
          status: 'pending'
          /**
           * Settles with the request's result. A rejection means the request
           * was aborted, and the entry is dropped.
           */
          promise: PromiseLike<
            DehydratedQueryResult<
              DataFromAnyQueryDefinition<Definitions, EndpointName>
            >
          >
        }
    )
  : never

/**
 * One query cache entry in a dehydrated payload. The cache key is not part
 * of the entry: the client computes it from `endpointName` and
 * `originalArgs` with its own `serializeQueryArgs`, so entries can also be
 * written by hand.
 */
export type DehydratedQueryEntry<
  Definitions extends EndpointDefinitions = EndpointDefinitions,
> = [AllQueryKeys<Definitions>] extends [never]
  ? AnyDehydratedQueryEntry
  : DehydratedQueryEntryFor<Definitions, AllQueryKeys<Definitions>>

type AnyDehydratedQueryEntry = {
  endpointName: string
  originalArgs: unknown
  startedTimeStamp?: number
} & (
  | { status: 'fulfilled'; data: unknown; fulfilledTimeStamp?: number }
  | { status: 'rejected'; error: unknown; data?: unknown }
  | { status: 'pending'; promise: PromiseLike<DehydratedQueryResult> }
)

/**
 * The payload `dehydrate` returns and `hydrate` accepts. It is plain data
 * except for the promises of pending entries.
 */
export type DehydratedState<
  Definitions extends EndpointDefinitions = EndpointDefinitions,
  ReducerPath extends string = string,
> = {
  version: typeof DEHYDRATED_STATE_VERSION
  reducerPath: ReducerPath
  queries: DehydratedQueryEntry<Definitions>[]
}

/**
 * The `DehydratedState` of one api, for places that store or pass a payload,
 * such as a router context: `DehydratedStateFromApi<typeof api>`.
 */
export type DehydratedStateFromApi<T> =
  T extends ApiLike<any, infer Definitions, infer ReducerPath, any, any>
    ? DehydratedState<Definitions, ReducerPath>
    : never

type AnyDehydratedState = {
  version: typeof DEHYDRATED_STATE_VERSION
  reducerPath: string
  queries: AnyDehydratedQueryEntry[]
}

type DehydrateCandidateFor<
  Definitions extends EndpointDefinitions,
  EndpointName extends AllQueryKeys<Definitions>,
> = EndpointName extends unknown
  ? {
      queryCacheKey: string
      endpointName: EndpointName
      originalArgs: QueryArgFromAnyQueryDefinition<Definitions, EndpointName>
      status: 'fulfilled' | 'rejected' | 'pending'
    }
  : never

type AnyDehydrateCandidate = {
  queryCacheKey: string
  endpointName: string
  originalArgs: unknown
  status: 'fulfilled' | 'rejected' | 'pending'
}

/**
 * A query cache entry as `dehydrate` sees it before writing it out.
 * Checking `endpointName` narrows `originalArgs`.
 */
export type DehydrateCandidate<
  Definitions extends EndpointDefinitions = EndpointDefinitions,
> = [AllQueryKeys<Definitions>] extends [never]
  ? AnyDehydrateCandidate
  : DehydrateCandidateFor<Definitions, AllQueryKeys<Definitions>>

export type DehydrateOptions<
  Definitions extends EndpointDefinitions = EndpointDefinitions,
> = {
  /**
   * Also writes out entries whose request is still running, with a promise
   * that settles when the request does. The payload then has to go through
   * a serializer that supports promises, such as React Server Components or
   * seroval. Defaults to `false`, and stays opt-in in 3.0.
   */
  includePending?: boolean
  /**
   * Replaces the error of each rejected entry, including requests that fail
   * after `dehydrate` when `includePending` is set. Errors can hold server
   * details, so the default writes
   * `{ name: 'RedactedError', message: 'Error redacted during dehydrate' }`
   * and, in development on the server, logs the original. Return the error
   * unchanged to send it as is. The default stays the same in 3.0.
   */
  redactError?(error: unknown, entry: DehydrateCandidate<Definitions>): unknown
  /**
   * Called for every fulfilled or rejected entry, and every pending entry
   * when `includePending` is set. Return `false` to leave the entry out.
   */
  shouldDehydrateQuery?(entry: DehydrateCandidate<Definitions>): boolean
}

export type HydrateOptions<
  Definitions extends EndpointDefinitions = EndpointDefinitions,
> = {
  /**
   * Runs `onCacheEntryAdded` for entries that hydration creates. Hydrated
   * pending requests never run `onQueryStarted`, because the server sent
   * them. Defaults to `false` in 2.x and becomes the default in 3.0.
   */
  runLifecycles?: boolean
  /**
   * Keeps each hydrated entry for at least this many seconds while nothing
   * subscribes to it, so components that mount after hydration still find
   * it. The entry is kept for `max(keepUnusedDataFor, retainFor)`. Defaults
   * to 30, and stays the default in 3.0.
   */
  retainFor?: number
  /** Return `false` to skip an entry. */
  shouldHydrateQuery?(entry: DehydratedQueryEntry<Definitions>): boolean
  /**
   * Decides whether an entry replaces the cache entry already stored for its
   * key. Called only when the cache has an entry and no request is running
   * for it. Return `true` to write the incoming entry.
   *
   * The default replaces the cache entry only if the incoming entry is
   * newer: its `fulfilledTimeStamp` (fulfilled entries) or
   * `startedTimeStamp` (pending and rejected entries) is later than the
   * cache entry's. Those timestamps come from two machines. Passing this
   * option replaces that comparison completely, so hydrating the same entry
   * twice writes it twice unless the function returns `false`.
   *
   * Stays an option in 3.0.
   */
  shouldReplaceEntry?(
    incoming: DehydratedQueryEntry<Definitions>,
    existing: QueryCacheEntry<any>,
  ): boolean
  /**
   * Writes fulfilled entries even when this client is running a request for
   * the same key, and ignores that request's data when it resolves, because
   * it started before the server's value arrived. The request still settles
   * the entry's status and error. A pending entry for such a key is written
   * once its promise resolves. Rejected entries for such a key are still
   * skipped.
   *
   * Without this option, entries for a key with a running request are
   * skipped. Same meaning as the `upsertQueryEntries` option. Whether this
   * becomes the default in 3.0 is undecided.
   */
  ignoreEarlierFetches?: boolean
  /**
   * Leave the request state (`status`, `requestId`, `error`, timestamps)
   * of entries that already have a request unchanged, and only write
   * `data`. For those entries, rejected entries are skipped and pending
   * entries are written once their promise resolves. Entries without a
   * request are created normally.
   *
   * Same meaning as the `upsertQueryEntries` option. Planned to become the
   * default in 3.0.
   */
  keepRequestState?: boolean
}

const DEFAULT_RETAIN_FOR = 30

const redactedError = {
  name: 'RedactedError',
  message: 'Error redacted during dehydrate',
}

type HydrationDispatch = ThunkDispatch<unknown, unknown, UnknownAction>

type QueryEntry = QuerySubState<any>

type AnyApi = Api<any, any, any, any>

function defaultRedactError(error: unknown, entry: AnyDehydrateCandidate) {
  if (process.env.NODE_ENV !== 'production' && typeof window === 'undefined') {
    console.error(
      `RTK Query: the error of "${entry.queryCacheKey}" was redacted during dehydrate. Pass \`redactError\` to send errors to the client. Original error:`,
      error,
    )
  }
  return redactedError
}

/**
 * Reads a thenable that has already settled without waiting, following the
 * `status` / `value` / `reason` fields React sets on promises it has read.
 */
function readSettledThenable(thenable: PromiseLike<unknown>) {
  const { status, value } = thenable as { status?: unknown; value?: unknown }
  if (status === 'fulfilled') return { settled: true as const, value }
  if (status === 'rejected') return { settled: true as const, rejected: true }
  return { settled: false as const }
}

function isDehydratedResult(value: unknown): value is DehydratedQueryResult {
  return (
    !!value &&
    typeof value === 'object' &&
    ('data' in value || 'error' in value)
  )
}

/** `{ error: undefined }` is an error; `{ data, error: undefined }` is not. */
function isErrorResult(
  result: DehydratedQueryResult,
): result is { error: unknown } {
  return (
    'error' in result && (result.error !== undefined || !('data' in result))
  )
}

function isInfiniteDataShape(data: unknown) {
  const { pages, pageParams } = (data ?? {}) as Partial<
    InfiniteData<unknown, unknown>
  >
  return (
    Array.isArray(pages) &&
    Array.isArray(pageParams) &&
    pages.length === pageParams.length
  )
}

type CheckedValue = { value: unknown } | { promise: Promise<unknown> }

type Validation = CheckedValue | { invalid: true }

/** Marks a promise as handled, so one that is never read does not warn. */
function handled(promise: Promise<unknown>): { promise: Promise<unknown> } {
  promise.then(undefined, noop)
  return { promise }
}

function warn(message: string) {
  console.warn(`RTK Query: ${message}`)
}

function isDehydratedEntry(entry: unknown) {
  const e = (entry ?? {}) as Record<string, unknown>
  return (
    typeof e.endpointName === 'string' &&
    (e.status === STATUS_FULFILLED
      ? 'data' in e
      : e.status === STATUS_REJECTED
        ? 'error' in e
        : e.status === STATUS_PENDING && isThenable(e.promise))
  )
}

/** Only called in development, for an entry `isDehydratedEntry` rejects. */
function describeEntryError(entry: unknown) {
  if (!entry || typeof entry !== 'object') return 'it is not an object'
  const { endpointName, status } = entry as Record<string, unknown>
  if (typeof endpointName !== 'string') return '`endpointName` is not a string'
  switch (status) {
    case STATUS_FULFILLED:
      return 'a fulfilled entry has no `data`'
    case STATUS_REJECTED:
      return 'a rejected entry has no `error`'
    case STATUS_PENDING:
      return 'a pending entry has no `promise`'
    default:
      return '`status` is not "fulfilled", "rejected" or "pending"'
  }
}

/** Only called in development, for a payload `hydrate` can't read. */
function describePayloadError(
  payload: AnyDehydratedState,
  reducerPath: string,
) {
  if (!payload || typeof payload !== 'object')
    return '`hydrate` was called without a dehydrated payload.'
  if (payload.version !== DEHYDRATED_STATE_VERSION)
    return `\`hydrate\` received a payload with version ${String(payload.version)}, but only version ${DEHYDRATED_STATE_VERSION} is supported. Nothing was hydrated.`
  if (payload.reducerPath !== reducerPath)
    return `\`hydrate\` received a payload for reducerPath "${String(payload.reducerPath)}", but this API uses "${reducerPath}". Nothing was hydrated.`
  return '`hydrate` received a payload without a `queries` array.'
}

/**
 * A thunk that writes the store's query cache entries for `api` out as a
 * versioned payload for `hydrate`, for example to send server-fetched data
 * to the client. Mutations, subscriptions and uninitialized entries are left
 * out. Errors pass through `redactError`, which replaces them by default.
 *
 * `data` is the cached value after `transformResponse`. Cache keys are not
 * written; the client computes them with its own `serializeQueryArgs`.
 *
 * @example
 *
 * ```ts
 * const payload = store.dispatch(dehydrate(api, { includePending: true }))
 * ```
 */
export function dehydrate<
  Definitions extends EndpointDefinitions,
  ReducerPath extends string,
>(
  api: ApiLike<any, Definitions, ReducerPath, any, any>,
  // The callbacks are spelled out instead of using
  // `DehydrateOptions<Definitions>`: TypeScript measures a generic alias as
  // invariant here, and a variable typed as plain `DehydrateOptions` would
  // not be accepted. The same applies to `hydrate`'s options.
  options?: Omit<DehydrateOptions, 'redactError' | 'shouldDehydrateQuery'> & {
    redactError?(
      error: unknown,
      entry: DehydrateCandidate<NoInfer<Definitions>>,
    ): unknown
    shouldDehydrateQuery?(
      entry: DehydrateCandidate<NoInfer<Definitions>>,
    ): boolean
  },
): ThunkAction<
  DehydratedState<Definitions, ReducerPath>,
  any,
  any,
  UnknownAction
>
export function dehydrate(
  api: object,
  options: DehydrateOptions = {},
): ThunkAction<AnyDehydratedState, unknown, unknown, UnknownAction> {
  const { reducerPath } = api as AnyApi
  const { getRuntime, selectQueryEntry } = getApiInternals(api)
  return (dispatch, getState) => {
    const {
      includePending = false,
      redactError = defaultRedactError,
      shouldDehydrateQuery,
    } = options
    const runtime = getRuntime(dispatch)
    const state = getState() as Record<
      string,
      { queries?: Record<string, QueryEntry | undefined> } | undefined
    >
    const queries = state[reducerPath]?.queries ?? {}
    const result: AnyDehydratedQueryEntry[] = []

    for (const [queryCacheKey, entry] of Object.entries(queries)) {
      if (!entry?.endpointName) continue
      const { status, endpointName, originalArgs, startedTimeStamp } = entry
      if (status !== STATUS_FULFILLED && status !== STATUS_REJECTED) {
        if (status !== STATUS_PENDING || !includePending) continue
      }
      const candidate: AnyDehydrateCandidate = {
        queryCacheKey,
        endpointName,
        originalArgs,
        status,
      }
      if (shouldDehydrateQuery && !shouldDehydrateQuery(candidate)) continue
      const base = { endpointName, originalArgs, startedTimeStamp }

      if (status === STATUS_FULFILLED) {
        result.push({
          ...base,
          status,
          data: entry.data,
          fulfilledTimeStamp: entry.fulfilledTimeStamp,
        })
      } else if (status === STATUS_REJECTED) {
        result.push({
          ...base,
          status,
          error: redactError(entry.error, candidate),
          ...(entry.data !== undefined && { data: entry.data }),
        })
      } else {
        // A pending entry restored from another store has no request here
        const running =
          runtime && findRunningRequest(runtime, queryCacheKey, entry)
        if (!running) continue
        const promise = running.outcome.then(
          ({ state, removed }): DehydratedQueryResult => {
            const settled = !removed && selectQueryEntry(state, queryCacheKey)
            if (settled && settled.status === STATUS_FULFILLED) {
              return { data: settled.data }
            }
            // A request aborted on the server is dropped on the client,
            // like one removed before it settled
            if (
              settled &&
              settled.status === STATUS_REJECTED &&
              (settled.error as { name?: unknown } | undefined)?.name !==
                'AbortError'
            ) {
              return { error: redactError(settled.error, candidate) }
            }
            if (process.env.NODE_ENV !== 'production' && removed) {
              console.warn(
                `RTK Query: "${queryCacheKey}" was ${removed === 'reset' ? 'cleared by `resetApiState`' : 'removed'} after \`dehydrate\` and before its request settled, so the client will drop the entry and fetch it again. To send the result, wait for running queries (\`getRunningQueriesThunk\`) before removing entries or calling \`resetApiState\`.`,
              )
            }
            throw new Error(
              `RTK Query: the request for "${queryCacheKey}" was aborted before it settled.`,
            )
          },
        )
        // Readers still see the rejection; this only stops an unread
        // promise from being reported as an unhandled rejection
        promise.then(undefined, noop)
        result.push({ ...base, status, promise })
      }
    }

    return {
      version: DEHYDRATED_STATE_VERSION,
      reducerPath,
      queries: result,
    }
  }
}

/**
 * A thunk that writes a payload from `dehydrate`, or one written by hand,
 * into the cache of `api`. It can be dispatched many times with partial
 * payloads, and hydrating the same entry twice changes nothing.
 *
 * An entry is skipped when the cache already has data at least as new, or
 * when this client is running a request for it. `shouldReplaceEntry`,
 * `ignoreEarlierFetches` and `keepRequestState` change those rules.
 * Fulfilled and rejected entries are written in one batched action. Pending
 * entries start a request that settles with their promise, which
 * `getRunningQueryThunk` returns. `responseSchema` runs on hydrated data
 * unless `skipSchemaValidation` skips it. `providesTags` runs on hydrated
 * entries with `meta` set to `undefined`, because the payload does not carry
 * the server's base query meta.
 *
 * A payload with an unknown `version` or another `reducerPath` is ignored
 * with a warning in development.
 *
 * @example
 *
 * ```ts
 * store.dispatch(hydrate(api, payload))
 * ```
 */
export function hydrate<
  Definitions extends EndpointDefinitions,
  ReducerPath extends string,
>(
  api: ApiLike<any, Definitions, ReducerPath, any, any>,
  payload: DehydratedState<NoInfer<Definitions>, NoInfer<ReducerPath>>,
  options?: Omit<
    HydrateOptions,
    'shouldHydrateQuery' | 'shouldReplaceEntry'
  > & {
    shouldHydrateQuery?(
      entry: DehydratedQueryEntry<NoInfer<Definitions>>,
    ): boolean
    shouldReplaceEntry?(
      incoming: DehydratedQueryEntry<NoInfer<Definitions>>,
      existing: QueryCacheEntry<any>,
    ): boolean
  },
): ThunkAction<void, any, any, UnknownAction>
export function hydrate(
  api: object,
  payload: AnyDehydratedState,
  options?: HydrateOptions,
): ThunkAction<void, unknown, unknown, UnknownAction> {
  return buildHydrate(api as AnyApi)(payload, options)
}

function buildHydrate(api: AnyApi) {
  const { reducerPath, internalActions: sliceActions } = api
  const {
    context: { endpointDefinitions },
    serializeQueryArgs,
    assertTagType,
    skipSchemaValidation: globalSkipSchemaValidation,
    getRuntime,
    selectQueryEntry,
  } = getApiInternals(api)

  /**
   * Validates hydrated data with `responseSchema`. Returns the validated data
   * when the schema is sync and passes. Otherwise returns a promise that
   * resolves to the validated data or rejects with the schema error; those
   * entries go through a request so failures are handled the same way as for
   * a fetch. An infinite query's data must have `pages` and `pageParams`
   * arrays of the same length, or it is invalid.
   */
  function validate(endpointName: string, data: unknown): Validation {
    const definition = endpointDefinitions[endpointName]
    const isInfinite = isInfiniteQueryDefinition(definition)
    if (isInfinite && !isInfiniteDataShape(data)) return { invalid: true }
    const {
      responseSchema,
      skipSchemaValidation = globalSkipSchemaValidation,
    } = definition
    if (!responseSchema || shouldSkip(skipSchemaValidation, 'response')) {
      return { value: data }
    }
    const validateOne = (value: unknown): CheckedValue => {
      let result: ReturnType<(typeof responseSchema)['~standard']['validate']>
      try {
        result = responseSchema['~standard'].validate(value)
      } catch (error) {
        return handled(Promise.reject(error))
      }
      if (isThenable(result)) {
        return handled(
          Promise.resolve(result).then((settled) => {
            if (settled.issues) {
              throw new NamedSchemaError(
                settled.issues,
                value,
                'responseSchema',
                undefined,
              )
            }
            return settled.value
          }),
        )
      }
      if (result.issues) {
        return handled(
          Promise.reject(
            new NamedSchemaError(
              result.issues,
              value,
              'responseSchema',
              undefined,
            ),
          ),
        )
      }
      return { value: result.value }
    }
    if (!isInfinite) return validateOne(data)
    const infiniteData = data as InfiniteData<unknown, unknown>
    const pages = infiniteData.pages.map(validateOne)
    if (pages.every((page) => 'value' in page)) {
      return {
        value: {
          ...infiniteData,
          pages: pages.map((page) => (page as { value: unknown }).value),
        },
      }
    }
    return handled(
      Promise.all(
        pages.map((page) => ('value' in page ? page.value : page.promise)),
      ).then((validPages) => ({ ...infiniteData, pages: validPages })),
    )
  }

  /**
   * Validation for a value read later, from a pending entry's promise. An
   * invalid shape is treated like an aborted request.
   */
  async function validateLater(
    endpointName: string,
    data: unknown,
  ): Promise<{ value: unknown } | undefined> {
    const validation = validate(endpointName, data)
    if ('invalid' in validation) return undefined
    if ('value' in validation) return validation
    return { value: await validation.promise }
  }

  function getProvidedTags(
    description: QueryThunkArg,
    data: unknown,
    error: unknown,
  ): readonly FullTagDescription<string>[] {
    try {
      return calculateProvidedBy(
        endpointDefinitions[description.endpointName]
          .providesTags as ResultDescription<
          string,
          unknown,
          unknown,
          unknown,
          unknown
        >,
        data,
        error,
        description.originalArgs,
        // The server's response meta is not part of the payload
        undefined,
        assertTagType,
      )
    } catch {
      return []
    }
  }

  function getExistingTime(existing: QueryEntry | undefined) {
    if (existing?.status === STATUS_FULFILLED)
      return existing.fulfilledTimeStamp
    if (
      existing?.status === STATUS_REJECTED ||
      existing?.status === STATUS_PENDING
    ) {
      return existing.startedTimeStamp
    }
    return undefined
  }

  function hydrate(
    payload: AnyDehydratedState,
    options: HydrateOptions = {},
  ): ThunkAction<void, unknown, unknown, UnknownAction> {
    return (dispatch, getState) => {
      if (
        payload?.version !== DEHYDRATED_STATE_VERSION ||
        payload.reducerPath !== reducerPath ||
        !Array.isArray(payload.queries)
      ) {
        if (process.env.NODE_ENV !== 'production') {
          warn(describePayloadError(payload, reducerPath))
        }
        return
      }

      const {
        runLifecycles = false,
        retainFor = DEFAULT_RETAIN_FOR,
        shouldHydrateQuery,
        shouldReplaceEntry,
        ignoreEarlierFetches = false,
        keepRequestState = false,
      } = options
      const actionOptions = {
        runLifecycles,
        retainFor,
        ignoreEarlierFetches,
        keepRequestState,
      }
      const runtime = getRuntime(dispatch)
      const state = getState()
      const now = Date.now()
      const settledEntries: ProcessedHydratedEntry[] = []
      const pendingEntries: {
        arg: QueryThunkArg
        promise: PromiseLike<unknown>
        validated?: Promise<unknown>
      }[] = []
      const waitingEntries: {
        arg: QueryThunkArg
        startedTimeStamp: number | undefined
        startedSeq: number | undefined
        promise: PromiseLike<unknown>
        validated?: Promise<unknown>
      }[] = []
      const seen = new Set<string>()

      for (const entry of payload.queries) {
        if (!isDehydratedEntry(entry)) {
          if (process.env.NODE_ENV !== 'production') {
            warn(
              `\`hydrate\` skipped an entry because ${describeEntryError(entry)}.`,
            )
          }
          continue
        }
        const { endpointName, originalArgs } = entry
        const endpointDefinition = endpointDefinitions[endpointName]
        if (!endpointDefinition || !isAnyQueryDefinition(endpointDefinition)) {
          if (process.env.NODE_ENV !== 'production') {
            warn(
              `\`hydrate\` skipped an entry for "${endpointName}", which is not a query endpoint of this API.`,
            )
          }
          continue
        }
        if (shouldHydrateQuery && !shouldHydrateQuery(entry)) continue

        const queryCacheKey = serializeQueryArgs({
          queryArgs: originalArgs,
          endpointDefinition,
          endpointName,
        })
        // The first entry for a key wins within one payload
        if (seen.has(queryCacheKey)) continue
        const existing = selectQueryEntry(state, queryCacheKey)
        // A request this client started is only replaced with
        // `ignoreEarlierFetches`
        const running =
          !!runtime && !!findRunningRequest(runtime, queryCacheKey, existing)
        if (running && !ignoreEarlierFetches) continue
        const keepsRequest = keepRequestState && !!existing?.requestId
        const waits = running || keepsRequest

        let status: string = entry.status
        let result: DehydratedQueryResult | undefined
        let fulfilledTimeStamp =
          entry.status === STATUS_FULFILLED
            ? entry.fulfilledTimeStamp
            : undefined
        let pendingPromise: PromiseLike<unknown> | undefined

        if (entry.status === STATUS_PENDING) {
          const read = readSettledThenable(entry.promise)
          if (read.settled) {
            if (read.rejected || !isDehydratedResult(read.value)) continue
            result = read.value
            status = isErrorResult(result) ? STATUS_REJECTED : STATUS_FULFILLED
            fulfilledTimeStamp = now
          } else {
            pendingPromise = entry.promise
          }
        }

        if (waits && status === STATUS_REJECTED) continue
        if (!running && existing && existing.status !== STATUS_UNINITIALIZED) {
          const replace = shouldReplaceEntry
            ? shouldReplaceEntry(entry, { ...existing, queryCacheKey } as any)
            : isNewer(entry, existing, now)
          if (!replace) continue
        }

        const arg: QueryThunkArg = {
          type: ENDPOINT_QUERY as 'query',
          endpointName,
          originalArgs,
          queryCacheKey,
          startReason: 'hydrate',
        }
        const wait = (
          promise: PromiseLike<unknown>,
          validated?: Promise<unknown>,
        ) =>
          waitingEntries.push({
            arg,
            startedTimeStamp: entry.startedTimeStamp,
            startedSeq: existing?.startedSeq,
            promise,
            validated,
          })

        if (pendingPromise) {
          seen.add(queryCacheKey)
          if (waits) wait(pendingPromise)
          else pendingEntries.push({ arg, promise: pendingPromise })
          continue
        }

        const settled: DehydratedQueryResult =
          result ??
          (entry.status === STATUS_FULFILLED
            ? { data: entry.data }
            : { error: (entry as { error: unknown }).error })

        if (status === STATUS_FULFILLED) {
          const validation = validate(endpointName, settled.data)
          if ('invalid' in validation) {
            if (process.env.NODE_ENV !== 'production') {
              warn(
                `\`hydrate\` skipped an entry for "${endpointName}" because its data is not infinite query data with \`pages\` and \`pageParams\` arrays of the same length.`,
              )
            }
            continue
          }
          seen.add(queryCacheKey)
          if ('promise' in validation) {
            const promise = Promise.resolve(settled)
            if (waits) wait(promise, validation.promise)
            else
              pendingEntries.push({
                arg,
                promise,
                validated: validation.promise,
              })
            continue
          }
          settledEntries.push({
            queryDescription: arg,
            status: STATUS_FULFILLED,
            hasData: true,
            data: validation.value,
            startedTimeStamp: entry.startedTimeStamp,
            fulfilledTimeStamp: fulfilledTimeStamp ?? entry.startedTimeStamp,
            providedTags: getProvidedTags(arg, validation.value, undefined),
            keepRequestId: running,
          })
        } else {
          seen.add(queryCacheKey)
          // Data kept with an error is only written when it validates
          // without waiting
          const retained =
            entry.status === STATUS_REJECTED && entry.data !== undefined
              ? validate(endpointName, entry.data)
              : undefined
          const hasData = !!retained && 'value' in retained
          const data = hasData
            ? (retained as { value: unknown }).value
            : undefined
          settledEntries.push({
            queryDescription: arg,
            status: STATUS_REJECTED,
            hasData,
            data,
            error: settled.error,
            startedTimeStamp: entry.startedTimeStamp,
            providedTags: getProvidedTags(arg, undefined, settled.error),
            keepRequestId: running,
          })
        }
      }

      if (settledEntries.length) {
        dispatch(sliceActions.queriesHydrated(settledEntries, actionOptions))
      }

      for (const { arg, promise, validated } of pendingEntries) {
        startPendingEntry(dispatch, getState, arg, promise, validated, {
          runLifecycles,
          retainFor,
        })
      }

      for (const waiting of waitingEntries) {
        writeWhenSettled(dispatch, getState, waiting, actionOptions)
      }
    }
  }

  /**
   * Writes an entry for a key this client is fetching, or whose request
   * state is kept, once its promise resolves. It is dropped if the cache
   * entry was removed or a newer request started in the meantime, if the
   * result is an error, or if its data fails validation.
   */
  function writeWhenSettled(
    dispatch: HydrationDispatch,
    getState: () => unknown,
    {
      arg,
      startedTimeStamp,
      startedSeq,
      promise,
      validated,
    }: {
      arg: QueryThunkArg
      startedTimeStamp: number | undefined
      startedSeq: number | undefined
      promise: PromiseLike<unknown>
      validated?: Promise<unknown>
    },
    actionOptions: Parameters<SliceActions['queriesHydrated']>[1],
  ) {
    const { endpointName, queryCacheKey } = arg
    const isCurrent = () => {
      const current = selectQueryEntry(getState(), queryCacheKey)
      return !!current && current.startedSeq === startedSeq
    }
    const write = async () => {
      const result = await Promise.resolve(promise)
      if (!isDehydratedResult(result) || isErrorResult(result)) return
      if (!isCurrent()) return
      const validation = validated
        ? { value: await validated }
        : await validateLater(endpointName, result.data)
      if (!validation || !isCurrent()) return
      const runtime = getRuntime(dispatch)
      const running =
        !!runtime &&
        !!findRunningRequest(
          runtime,
          queryCacheKey,
          selectQueryEntry(getState(), queryCacheKey),
        )
      dispatch(
        sliceActions.queriesHydrated(
          [
            {
              queryDescription: arg,
              status: STATUS_FULFILLED,
              hasData: true,
              data: validation.value,
              startedTimeStamp,
              fulfilledTimeStamp: Date.now(),
              providedTags: getProvidedTags(arg, validation.value, undefined),
              keepRequestId: running,
            },
          ],
          actionOptions,
        ),
      )
    }
    write().then(undefined, (error) => {
      if (
        process.env.NODE_ENV !== 'production' &&
        error instanceof NamedSchemaError
      ) {
        console.error(
          `RTK Query: \`hydrate\` dropped an entry for "${endpointName}" because its data failed \`responseSchema\` validation.`,
          error,
        )
      }
    })
  }

  function isNewer(
    entry: AnyDehydratedQueryEntry,
    existing: QueryEntry,
    now: number,
  ) {
    // An entry sent as pending is compared by when it started, even when its
    // promise has already settled here
    const payloadTime =
      (entry.status === STATUS_FULFILLED
        ? entry.fulfilledTimeStamp
        : undefined) ??
      entry.startedTimeStamp ??
      now
    const existingTime = getExistingTime(existing)
    return existingTime === undefined || existingTime < payloadTime
  }

  function startPendingEntry(
    dispatch: HydrationDispatch,
    getState: () => unknown,
    arg: QueryThunkArg,
    promise: PromiseLike<unknown>,
    validated: Promise<unknown> | undefined,
    { runLifecycles, retainFor }: { runLifecycles: boolean; retainFor: number },
  ) {
    const { endpointName, queryCacheKey } = arg
    const createdEntry = !selectQueryEntry(getState(), queryCacheKey)
    let requestId: string | undefined
    const abort = () => {
      // Aborted on the server. An entry that hydration created is removed;
      // an existing entry keeps its data and ends with an abort error.
      const entry = selectQueryEntry(getState(), queryCacheKey)
      if (
        createdEntry &&
        entry?.status === STATUS_PENDING &&
        entry.requestId === requestId
      ) {
        dispatch(sliceActions.removeQueryResult({ queryCacheKey }))
      }
      return new HandledError({
        name: 'AbortError',
        message: 'The hydrated request was aborted on the server.',
      })
    }
    const forceQueryFn = async (): Promise<QueryReturnValue> => {
      let result: unknown
      try {
        result = await Promise.resolve(promise)
      } catch {
        result = undefined
      }
      if (!isDehydratedResult(result)) throw abort()
      if (isErrorResult(result)) throw new HandledError(result.error)
      if (validated) return { data: await validated }
      const validation = await validateLater(endpointName, result.data)
      if (!validation) throw abort()
      return { data: validation.value }
    }
    const started = dispatch(
      (api.endpoints[endpointName] as ApiEndpointQuery<any, any>).initiate(
        arg.originalArgs,
        {
          subscribe: false,
          forceRefetch: true,
          retainFor,
          [forceQueryFnSymbol]: forceQueryFn,
          [startReasonSymbol]: 'hydrate',
          [hydrateLifecyclesSymbol]: runLifecycles,
        },
      ),
    )
    requestId = started.requestId
  }

  return hydrate
}
