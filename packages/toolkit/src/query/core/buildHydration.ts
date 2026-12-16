import type {
  ThunkAction,
  ThunkDispatch,
  UnknownAction,
} from '@reduxjs/toolkit'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { Api, ApiContext } from '../apiTypes'
import type { QueryReturnValue } from '../baseQueryTypes'
import type { InternalSerializeQueryArgs } from '../defaultSerializeQueryArgs'
import type {
  AssertTagTypes,
  EndpointDefinitions,
  FullTagDescription,
  ResultDescription,
  SchemaType,
} from '../endpointDefinitions'
import {
  calculateProvidedBy,
  ENDPOINT_QUERY,
  isAnyQueryDefinition,
  isInfiniteQueryDefinition,
} from '../endpointDefinitions'
import { HandledError } from '../HandledError'
import { parseWithSchema, shouldSkip } from '../standardSchema'
import type { InfiniteData, QueryCacheEntry, QuerySubState } from './apiState'
import {
  STATUS_FULFILLED,
  STATUS_PENDING,
  STATUS_REJECTED,
  STATUS_UNINITIALIZED,
} from './apiState'
import type { StartQueryActionCreatorOptions } from './buildInitiate'
import {
  forceQueryFnSymbol,
  hydrateLifecyclesSymbol,
  startReasonSymbol,
} from './buildInitiate'
import type { StoreRuntime } from './buildMiddleware/runtime'
import { findRunningRequest } from './buildMiddleware/runtime'
import type { ProcessedHydratedEntry, SliceActions } from './buildSlice'
import type {
  AllQueryKeys,
  DataFromAnyQueryDefinition,
  QueryArgFromAnyQueryDefinition,
  QueryThunkArg,
} from './buildThunks'
import { isThenable } from './buildThunks'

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
 * The payload `api.util.dehydrate` returns and `api.util.hydrate` accepts.
 * It is plain data except for the promises of pending entries.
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
  T extends Api<any, infer Definitions, infer ReducerPath, any>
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

const noop = () => {}

const redactedError = {
  name: 'RedactedError',
  message: 'Error redacted during dehydrate',
}

const isDev = () => process.env.NODE_ENV !== 'production'

type HydrationDispatch = ThunkDispatch<unknown, unknown, UnknownAction>

type QueryEntry = QuerySubState<any>

type InitiateQuery = (
  endpointName: string,
  arg: unknown,
  options: StartQueryActionCreatorOptions,
) => ThunkAction<{ requestId: string }, unknown, unknown, UnknownAction>

function defaultRedactError(error: unknown, entry: AnyDehydrateCandidate) {
  if (isDev() && typeof window === 'undefined') {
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

function getEntryError(entry: unknown): string | undefined {
  if (!entry || typeof entry !== 'object') return 'it is not an object'
  const e = entry as Record<string, unknown>
  if (typeof e.endpointName !== 'string')
    return '`endpointName` is not a string'
  switch (e.status) {
    case STATUS_FULFILLED:
      return 'data' in e ? undefined : 'a fulfilled entry has no `data`'
    case STATUS_REJECTED:
      return 'error' in e ? undefined : 'a rejected entry has no `error`'
    case STATUS_PENDING:
      return isThenable(e.promise)
        ? undefined
        : 'a pending entry has no `promise`'
    default:
      return '`status` is not "fulfilled", "rejected" or "pending"'
  }
}

export function buildHydration({
  reducerPath,
  context: { endpointDefinitions },
  serializeQueryArgs,
  assertTagType,
  skipSchemaValidation: globalSkipSchemaValidation,
  getRuntime,
  selectQueryEntry,
  sliceActions,
  initiateQuery,
}: {
  reducerPath: string
  context: ApiContext<EndpointDefinitions>
  serializeQueryArgs: InternalSerializeQueryArgs
  assertTagType: AssertTagTypes
  skipSchemaValidation?: boolean | SchemaType[]
  getRuntime: (dispatch: HydrationDispatch) => StoreRuntime | undefined
  selectQueryEntry: (
    state: unknown,
    queryCacheKey: string,
  ) => QueryEntry | undefined
  sliceActions: Pick<SliceActions, 'queriesHydrated' | 'removeQueryResult'>
  initiateQuery: InitiateQuery
}) {
  function dehydrate(
    options: DehydrateOptions = {},
  ): ThunkAction<AnyDehydratedState, unknown, unknown, UnknownAction> {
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
              if (settled && settled.status === STATUS_REJECTED) {
                return { error: redactError(settled.error, candidate) }
              }
              if (removed && isDev()) {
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
          promise.then(undefined, () => {})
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

  function warn(message: string) {
    if (isDev()) console.warn(`RTK Query: ${message}`)
  }

  /**
   * Validates hydrated data with `responseSchema` without waiting. Returns
   * the validated data, or `undefined` when the schema is async or fails;
   * those entries go through a request so failures are handled the same way
   * as for a fetch.
   */
  function validateSync(
    endpointName: string,
    data: unknown,
  ): { value: unknown } | undefined {
    const definition = endpointDefinitions[endpointName]
    const {
      responseSchema,
      skipSchemaValidation = globalSkipSchemaValidation,
    } = definition
    if (!responseSchema || shouldSkip(skipSchemaValidation, 'response')) {
      return { value: data }
    }
    const validate = (value: unknown) => {
      const result = responseSchema['~standard'].validate(value)
      return isThenable(result) || result.issues ? undefined : result
    }
    if (isInfiniteQueryDefinition(definition)) {
      const infiniteData = data as InfiniteData<unknown, unknown>
      if (!Array.isArray(infiniteData?.pages)) return undefined
      const pages: unknown[] = []
      for (const page of infiniteData.pages) {
        const result = validate(page)
        if (!result) return undefined
        pages.push(result.value)
      }
      return { value: { ...infiniteData, pages } }
    }
    return validate(data)
  }

  async function validateAsync(endpointName: string, data: unknown) {
    const definition = endpointDefinitions[endpointName]
    const {
      responseSchema,
      skipSchemaValidation = globalSkipSchemaValidation,
    } = definition
    if (!responseSchema || shouldSkip(skipSchemaValidation, 'response')) {
      return data
    }
    const parse = (value: unknown) =>
      parseWithSchema(
        responseSchema as StandardSchemaV1,
        value,
        'responseSchema',
        undefined,
      )
    if (isInfiniteQueryDefinition(definition)) {
      const infiniteData = data as InfiniteData<unknown, unknown>
      const pages = []
      for (const page of infiniteData.pages) pages.push(await parse(page))
      return { ...infiniteData, pages }
    }
    return parse(data)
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
      if (!payload || typeof payload !== 'object') {
        warn('`hydrate` was called without a dehydrated payload.')
        return
      }
      if (payload.version !== DEHYDRATED_STATE_VERSION) {
        warn(
          `\`hydrate\` received a payload with version ${String(payload.version)}, but only version ${DEHYDRATED_STATE_VERSION} is supported. Nothing was hydrated.`,
        )
        return
      }
      if (payload.reducerPath !== reducerPath) {
        warn(
          `\`hydrate\` received a payload for reducerPath "${String(payload.reducerPath)}", but this API uses "${reducerPath}". Nothing was hydrated.`,
        )
        return
      }
      if (!Array.isArray(payload.queries)) {
        warn('`hydrate` received a payload without a `queries` array.')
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
      const runtime = getRuntime(dispatch)
      const state = getState()
      const now = Date.now()
      const settledEntries: ProcessedHydratedEntry[] = []
      const pendingEntries: {
        arg: QueryThunkArg
        promise: PromiseLike<unknown>
      }[] = []
      const waitingEntries: {
        entry: AnyDehydratedQueryEntry
        promise: PromiseLike<unknown>
      }[] = []
      const seen = new Set<string>()

      for (const entry of payload.queries) {
        const entryError = getEntryError(entry)
        if (entryError) {
          warn(`\`hydrate\` skipped an entry because ${entryError}.`)
          continue
        }
        const { endpointName, originalArgs } = entry
        const endpointDefinition = endpointDefinitions[endpointName]
        if (!endpointDefinition || !isAnyQueryDefinition(endpointDefinition)) {
          warn(
            `\`hydrate\` skipped an entry for "${endpointName}", which is not a query endpoint of this API.`,
          )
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
            status =
              'error' in result && result.error !== undefined
                ? STATUS_REJECTED
                : STATUS_FULFILLED
            fulfilledTimeStamp = now
          } else {
            pendingPromise = entry.promise
          }
        }

        if ((running || keepsRequest) && status === STATUS_REJECTED) continue
        if (!running && existing && existing.status !== STATUS_UNINITIALIZED) {
          const replace = shouldReplaceEntry
            ? shouldReplaceEntry(entry, { ...existing, queryCacheKey } as any)
            : isNewer(entry, status, fulfilledTimeStamp, existing, now)
          if (!replace) continue
        }
        seen.add(queryCacheKey)

        if (pendingPromise && (running || keepsRequest)) {
          waitingEntries.push({ entry, promise: pendingPromise })
          continue
        }

        const arg: QueryThunkArg = {
          type: ENDPOINT_QUERY as 'query',
          endpointName,
          originalArgs,
          queryCacheKey,
          startReason: 'hydrate',
        }

        if (pendingPromise) {
          pendingEntries.push({ arg, promise: pendingPromise })
          continue
        }

        const settled: DehydratedQueryResult =
          result ??
          (entry.status === STATUS_FULFILLED
            ? { data: entry.data }
            : { error: (entry as { error: unknown }).error })

        if (status === STATUS_FULFILLED) {
          const validated = validateSync(endpointName, settled.data)
          if (!validated) {
            pendingEntries.push({ arg, promise: Promise.resolve(settled) })
            continue
          }
          settledEntries.push({
            queryDescription: arg,
            status: STATUS_FULFILLED,
            hasData: true,
            data: validated.value,
            startedTimeStamp: entry.startedTimeStamp,
            fulfilledTimeStamp: fulfilledTimeStamp ?? entry.startedTimeStamp,
            providedTags: getProvidedTags(arg, validated.value, undefined),
          })
        } else {
          const data = entry.status === STATUS_REJECTED ? entry.data : undefined
          settledEntries.push({
            queryDescription: arg,
            status: STATUS_REJECTED,
            hasData: data !== undefined,
            data,
            error: settled.error,
            startedTimeStamp: entry.startedTimeStamp,
            providedTags: getProvidedTags(arg, undefined, settled.error),
          })
        }
      }

      if (settledEntries.length) {
        dispatch(
          sliceActions.queriesHydrated(settledEntries, {
            runLifecycles,
            retainFor,
            ignoreEarlierFetches,
            keepRequestState,
          }),
        )
      }

      for (const { arg, promise } of pendingEntries) {
        startPendingEntry(dispatch, getState, arg, promise, {
          runLifecycles,
          retainFor,
        })
      }

      for (const { entry, promise } of waitingEntries) {
        Promise.resolve(promise).then((result) => {
          if (!isDehydratedResult(result)) return
          const { endpointName, originalArgs, startedTimeStamp } = entry
          const settled: AnyDehydratedQueryEntry =
            result.error !== undefined
              ? {
                  endpointName,
                  originalArgs,
                  startedTimeStamp,
                  status: STATUS_REJECTED,
                  error: result.error,
                }
              : {
                  endpointName,
                  originalArgs,
                  startedTimeStamp,
                  status: STATUS_FULFILLED,
                  data: result.data,
                  fulfilledTimeStamp: Date.now(),
                }
          dispatch(
            hydrate(
              {
                version: DEHYDRATED_STATE_VERSION,
                reducerPath,
                queries: [settled],
              },
              options,
            ),
          )
        }, noop)
      }
    }
  }

  function isNewer(
    entry: AnyDehydratedQueryEntry,
    status: string,
    fulfilledTimeStamp: number | undefined,
    existing: QueryEntry,
    now: number,
  ) {
    const payloadTime =
      (status === STATUS_FULFILLED ? fulfilledTimeStamp : undefined) ??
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
    { runLifecycles, retainFor }: { runLifecycles: boolean; retainFor: number },
  ) {
    const { endpointName, queryCacheKey } = arg
    const createdEntry = !selectQueryEntry(getState(), queryCacheKey)
    let requestId: string | undefined
    const forceQueryFn = async (): Promise<QueryReturnValue> => {
      let result: unknown
      try {
        result = await Promise.resolve(promise)
      } catch {
        result = undefined
      }
      if (!isDehydratedResult(result)) {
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
        throw new HandledError({
          name: 'AbortError',
          message: 'The hydrated request was aborted on the server.',
        })
      }
      if (result.error !== undefined) throw new HandledError(result.error)
      return { data: await validateAsync(endpointName, result.data) }
    }
    const started = dispatch(
      initiateQuery(endpointName, arg.originalArgs, {
        subscribe: false,
        forceRefetch: true,
        retainFor,
        [forceQueryFnSymbol]: forceQueryFn,
        [startReasonSymbol]: 'hydrate',
        [hydrateLifecyclesSymbol]: runLifecycles,
      }),
    )
    requestId = started.requestId
  }

  return { dehydrate, hydrate }
}
