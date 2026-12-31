/**
 * `useStartQuery` sends a request while rendering on the server when the
 * hydrated entry had already failed. Run with: node repro/start-query-failed-entry.ts
 */
import { createElement as h, Suspense, type ReactNode } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import {
  createApi,
  hydrate,
  useReadQuery,
  type BaseQueryFn,
  type TypedQueryRef,
} from '@reduxjs/toolkit/query/react'

let requests = 0
const baseQuery: BaseQueryFn<string, unknown, string> = async () => {
  requests++
  return { error: 'raw error from the second request' }
}

const api = createApi({
  baseQuery,
  endpoints: (build) => ({
    getItem: build.query<{ id: string }, string>({ query: (id) => id }),
  }),
})

function Query() {
  api.useGetItemQuery('a')
  return null
}
function SuspenseQuery() {
  api.useSuspenseGetItemQuery('a')
  return null
}
function Start() {
  const [itemRef] = api.endpoints.getItem.useStartQuery('a')
  return h(Suspense, { fallback: 'Loading' }, h(Read, { itemRef }))
}
function Read({ itemRef }: { itemRef: TypedQueryRef<{ id: string }, string> }) {
  useReadQuery(itemRef)
  return null
}

async function run(name: string, element: ReactNode) {
  requests = 0
  const store = configureStore({
    reducer: { api: api.reducer },
    middleware: (getDefault) => getDefault().concat(api.middleware),
  })
  store.dispatch(
    hydrate(api, {
      version: 1,
      reducerPath: 'api',
      queries: [
        {
          endpointName: 'getItem',
          originalArgs: 'a',
          status: 'rejected',
          error: 'redacted',
          startedTimeStamp: Date.now(),
        },
      ],
    }),
  )
  const errors: unknown[] = []
  const stream = await renderToReadableStream(
    h(Provider, {
      store,
      children: h(Suspense, { fallback: 'Loading' }, element),
    }),
    { onError: (error) => void errors.push(error) },
  )
  await new Response(stream).text()
  console.log(name, {
    requests,
    errors,
    entryError: api.endpoints.getItem.select('a')(store.getState()).error,
  })
}

await run('useQuery', h(Query))
await run('useSuspenseQuery', h(SuspenseQuery))
await run('useStartQuery', h(Start))
