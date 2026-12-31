import { configureStore } from '@reduxjs/toolkit'
import { createApi, dehydrate, hydrate } from '@reduxjs/toolkit/query'
import * as v from 'valibot'

type Note = { id: number; title: string }

/** A small API without a server. `requests` lists what it was asked for. */
export function setup({ schema = false, keepUnusedDataFor = 60 } = {}) {
  const requests: string[] = []
  const network: { mode: 'ok' | 'fail' | 'hang' } = { mode: 'ok' }
  const api = createApi({
    keepUnusedDataFor,
    baseQuery: async (path: string) => {
      requests.push(path)
      if (network.mode === 'hang') await new Promise(() => {})
      if (network.mode === 'fail') return { error: 'offline' }
      return {
        data: { id: Number(path.split('/')[1]), title: 'from request' },
      }
    },
    endpoints: (build) => ({
      getNote: build.query<Note, number>({
        query: (id) => `notes/${id}`,
        ...(schema && {
          responseSchema: v.object({ id: v.number(), title: v.string() }),
        }),
      }),
    }),
  })
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(api.middleware),
  })
  const inject = () =>
    api.injectEndpoints({
      endpoints: (build) => ({
        getLate: build.query<string, void>({ query: () => 'late/0' }),
      }),
    })
  const entry = (id = 1) => api.endpoints.getNote.select(id)(store.getState())
  const keys = () => Object.keys(store.getState().api.queries)
  return {
    api,
    store,
    requests,
    network,
    inject,
    entry,
    keys,
    dehydrate,
    hydrate,
  }
}

declare global {
  interface Window {
    setup: typeof setup
  }
}

window.setup = setup
