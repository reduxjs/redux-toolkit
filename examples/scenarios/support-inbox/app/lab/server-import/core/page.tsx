import { configureStore } from '@reduxjs/toolkit'
import { createApi, dehydrate, fetchBaseQuery } from '@reduxjs/toolkit/query'

export const dynamic = 'force-dynamic'

const coreApi = createApi({
  baseQuery: fetchBaseQuery({
    baseUrl: 'http://localhost:4330/',
    headers: { 'x-source': 'rsc' },
  }),
  endpoints: (build) => ({
    getProbe: build.query<{ key: string }, string>({
      query: (key) => `probe/${key}`,
    }),
  }),
})

/** The same as `../react`, with an API made by the entry point without hooks. */
export default async function ServerImportPage() {
  const store = configureStore({
    reducer: { api: coreApi.reducer },
    middleware: (getDefault) => getDefault().concat(coreApi.middleware),
  })
  await store.dispatch(coreApi.endpoints.getProbe.initiate('server-import'))
  const payload = store.dispatch(dehydrate(coreApi))
  return <pre data-testid="payload">{JSON.stringify(payload)}</pre>
}
