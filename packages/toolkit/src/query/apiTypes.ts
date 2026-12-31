import type { UnknownAction } from '@reduxjs/toolkit'
import type { BaseQueryFn } from './baseQueryTypes'
import type { CombinedState, CoreModule } from './core/index'
import type { ApiModules } from './core/module'
import type { CreateApiOptions } from './createApi'
import type {
  EndpointBuilder,
  EndpointDefinition,
  EndpointDefinitions,
  UpdateDefinitions,
} from './endpointDefinitions'
import type { UnionToIntersection, WithRequiredProp } from './tsHelpers'

export type ModuleName = keyof ApiModules<any, any, any, any>

export type Module<Name extends ModuleName> = {
  name: Name
  init<
    BaseQuery extends BaseQueryFn,
    Definitions extends EndpointDefinitions,
    ReducerPath extends string,
    TagTypes extends string,
  >(
    api: Api<BaseQuery, EndpointDefinitions, ReducerPath, TagTypes, ModuleName>,
    options: WithRequiredProp<
      CreateApiOptions<BaseQuery, Definitions, ReducerPath, TagTypes>,
      | 'reducerPath'
      | 'serializeQueryArgs'
      | 'keepUnusedDataFor'
      | 'refetchOnMountOrArgChange'
      | 'refetchOnFocus'
      | 'refetchOnReconnect'
      | 'invalidationBehavior'
      | 'tagTypes'
    >,
    context: ApiContext<Definitions>,
  ): {
    injectEndpoint(
      endpointName: string,
      definition: EndpointDefinition<any, any, any, any>,
    ): void
  }
}

export interface ApiContext<Definitions extends EndpointDefinitions> {
  apiUid: string
  endpointDefinitions: Definitions
  batch(cb: () => void): void
  extractRehydrationInfo: (
    action: UnknownAction,
  ) => CombinedState<any, any, any> | undefined
  hasRehydrationInfo: (action: UnknownAction) => boolean
}

export const getEndpointDefinition = <
  Definitions extends EndpointDefinitions,
  EndpointName extends keyof Definitions,
>(
  context: ApiContext<Definitions>,
  endpointName: EndpointName,
) => context.endpointDefinitions[endpointName]

type ExtraModules<Modules, Names extends keyof Modules> = [Names] extends [
  never,
]
  ? unknown
  : UnionToIntersection<Modules[Names]>

/**
 * The part of `Api` that functions such as `hydrate` infer the type
 * arguments from. Inferring them from `Api` itself makes TypeScript walk every
 * field, which costs about 70,000 to 290,000 instantiations.
 */
export interface ApiLike<
  BaseQuery extends BaseQueryFn,
  Definitions extends EndpointDefinitions,
  ReducerPath extends string,
  TagTypes extends string,
  Enhancers extends ModuleName,
> {
  /**
   * Only exists in the types. Do not read it.
   */
  // Methods are compared bivariantly, so this field does not make an `Api`
  // less assignable. The type is inline because declaration files have to be
  // able to name it.
  readonly '~types'?: {
    baseQuery(value: BaseQuery): void
    definitions(value: Definitions): void
    reducerPath(value: ReducerPath): void
    tagTypes(value: TagTypes): void
    enhancers(value: Enhancers): void
  }
}

export type Api<
  BaseQuery extends BaseQueryFn,
  Definitions extends EndpointDefinitions,
  ReducerPath extends string,
  TagTypes extends string,
  Enhancers extends ModuleName = CoreModule,
> = (CoreModule extends Enhancers
  ? ApiModules<BaseQuery, Definitions, ReducerPath, TagTypes>[CoreModule]
  : unknown) &
  ExtraModules<
    ApiModules<BaseQuery, Definitions, ReducerPath, TagTypes>,
    Exclude<Enhancers, CoreModule>
  > &
  ApiLike<BaseQuery, Definitions, ReducerPath, TagTypes, Enhancers> & {
    /**
     * A function to inject the endpoints into the original API, but also give you that same API with correct types for these endpoints back. Useful with code-splitting.
     */
    injectEndpoints<NewDefinitions extends EndpointDefinitions>(_: {
      endpoints: (
        build: EndpointBuilder<BaseQuery, TagTypes, ReducerPath>,
      ) => NewDefinitions
      /**
       * Optionally allows endpoints to be overridden if defined by multiple `injectEndpoints` calls.
       *
       * If set to `true`, will override existing endpoints with the new definition.
       * If set to `'throw'`, will throw an error if an endpoint is redefined with a different definition.
       * If set to `false` (or unset), will not override existing endpoints with the new definition, and log a warning in development.
       */
      overrideExisting?: boolean | 'throw'
    }): Api<
      BaseQuery,
      Definitions & NewDefinitions,
      ReducerPath,
      TagTypes,
      Enhancers
    >
    /**
     *A function to enhance a generated API with additional information. Useful with code-generation.
     */
    enhanceEndpoints<
      NewTagTypes extends string = never,
      NewDefinitions extends EndpointDefinitions = never,
    >(_: {
      addTagTypes?: readonly NewTagTypes[]
      endpoints?: UpdateDefinitions<
        Definitions,
        TagTypes | NoInfer<NewTagTypes>,
        NewDefinitions
      > extends infer NewDefinitions
        ? {
            [K in keyof NewDefinitions]?:
              | Partial<NewDefinitions[K]>
              | ((definition: NewDefinitions[K]) => void)
          }
        : never
    }): Api<
      BaseQuery,
      UpdateDefinitions<Definitions, TagTypes | NewTagTypes, NewDefinitions>,
      ReducerPath,
      TagTypes | NewTagTypes,
      Enhancers
    >
  }
