import { buildCreateApi } from '../createApi'
import { coreModule } from './module'
import { immerAdapterWithPatches } from './rtkImports'

export const createApi = /* @__PURE__ */ buildCreateApi(
  /* @__PURE__ */ coreModule({ immutability: immerAdapterWithPatches }),
)

export { QueryStatus } from './apiState'
export type {
  ApiRootState,
  CombinedState,
  InfiniteData,
  InfiniteQueryConfigOptions,
  InfiniteQuerySubState,
  MutationKeys,
  PollingInterval,
  QueryCacheKey,
  QueryKeys,
  QuerySubState,
  RootState,
  SubscriptionOptions,
} from './apiState'
export type {
  InfiniteQueryActionCreatorResult,
  MutationActionCreatorResult,
  QueryActionCreatorResult,
  StartQueryActionCreatorOptions,
} from './buildInitiate'
export type {
  MutationCacheLifecycleApi,
  MutationLifecycleApi,
  QueryCacheLifecycleApi,
  QueryLifecycleApi,
  SubscriptionSelectors,
  TypedMutationOnQueryStarted,
  TypedQueryOnQueryStarted,
} from './buildMiddleware/index'
export { skipToken } from './buildSelectors'
export type {
  InfiniteQueryResultSelectorResult,
  MutationResultSelectorResult,
  QueryResultSelectorResult,
  SkipToken,
} from './buildSelectors'
export type { SliceActions, UpsertEntriesOptions } from './buildSlice'
export type {
  AllQueryKeys,
  Patch,
  PatchQueryDataThunk,
  QueryArgFromAnyQueryDefinition,
  RemoveQueryDataOptions,
  RemoveQueryDataThunk,
  UpdateQueryDataThunk,
  UpsertQueryDataThunk,
} from './buildThunks'
export { coreModuleName } from './module'
export type {
  ApiEndpointInfiniteQuery,
  ApiEndpointMutation,
  ApiEndpointQuery,
  ApiMiddlewareState,
  CoreModule,
  InternalActions,
  PrefetchOptions,
  ThunkWithReturnValue,
} from './module'
export { setupListeners } from './setupListeners'
export { buildCreateApi, coreModule }
