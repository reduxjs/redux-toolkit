/**
 * Checked by `pnpm typecheck`, never run. Shows which payload types TanStack accepts without a cast.
 */
import { createRouter } from '@tanstack/react-router'
import {
  dehydrate,
  hydrate,
  type DehydratedStateFromApi,
} from '@reduxjs/toolkit/query'
import { routeTree } from '../src/routeTree.gen'
import { api } from '../src/store/api'
import { makeStore } from '../src/store/store'

type Payload = DehydratedStateFromApi<typeof api>
type SafeError = { name?: string; message?: string }

type MapResult<R, E> = R extends { error: unknown }
  ? { error: E; data?: undefined }
  : R

type MapEntry<T, E, P extends 'Promise' | 'PromiseLike'> = T extends {
  promise: PromiseLike<infer R>
}
  ? Omit<T, 'promise'> & {
      promise: P extends 'Promise'
        ? Promise<MapResult<R, E>>
        : PromiseLike<MapResult<R, E>>
    }
  : T extends { status: 'rejected' }
    ? Omit<T, 'error'> & { error: E }
    : T

/** The payload with a different error type and promise type, and nothing else changed. */
type PayloadWith<E, P extends 'Promise' | 'PromiseLike'> = Omit<
  Payload,
  'queries'
> & { queries: MapEntry<Payload['queries'][number], E, P>[] }

const store = makeStore()
const context = { store }

export const asIs = () =>
  createRouter({
    routeTree,
    context,
    // @ts-expect-error `error: unknown` may not be serializable
    dehydrate: () => ({ rtkQuery: store.dispatch(dehydrate(api)) }),
  })

export const serializableErrorOnly = () =>
  createRouter({
    routeTree,
    context,
    // @ts-expect-error `PromiseLike` is not a `Promise`, so its `then` method is rejected
    dehydrate: () => ({
      rtkQuery: {} as PayloadWith<SafeError, 'PromiseLike'>,
    }),
  })

export const realPromiseOnly = () =>
  createRouter({
    routeTree,
    context,
    // @ts-expect-error `error: unknown` may not be serializable
    dehydrate: () => ({ rtkQuery: {} as PayloadWith<unknown, 'Promise'> }),
  })

export const both = () =>
  createRouter({
    routeTree,
    context,
    dehydrate: () => ({ rtkQuery: {} as PayloadWith<SafeError, 'Promise'> }),
    hydrate: ({ rtkQuery }) => {
      store.dispatch(hydrate(api, rtkQuery))
    },
  })
