import type { Dispatch } from '@reduxjs/toolkit'
import type { ApiContext } from '../apiTypes'
import type { InternalSerializeQueryArgs } from '../defaultSerializeQueryArgs'
import type {
  AssertTagTypes,
  EndpointDefinitions,
  SchemaType,
} from '../endpointDefinitions'
import type { QuerySubState } from './apiState'
import type { StoreRuntime } from './buildMiddleware/runtime'

/**
 * The parts of an api that standalone functions such as `hydrate` need and
 * that are not on the api object.
 */
export type ApiInternals = {
  context: ApiContext<EndpointDefinitions>
  serializeQueryArgs: InternalSerializeQueryArgs
  assertTagType: AssertTagTypes
  skipSchemaValidation?: boolean | SchemaType[]
  getRuntime: (dispatch: Dispatch) => StoreRuntime | undefined
  selectQueryEntry: (
    state: unknown,
    queryCacheKey: string,
  ) => QuerySubState<any> | undefined
}

const internalsByApi = /* @__PURE__ */ new WeakMap<object, ApiInternals>()

export function setApiInternals(api: object, internals: ApiInternals) {
  internalsByApi.set(api, internals)
}

export function getApiInternals(api: object): ApiInternals {
  const internals = internalsByApi.get(api)
  if (!internals) {
    throw new Error(
      'RTK Query: this function needs an api from `createApi`, created by the same copy of Redux Toolkit.',
    )
  }
  return internals
}
