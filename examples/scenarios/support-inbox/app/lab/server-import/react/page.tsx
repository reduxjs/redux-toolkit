import { dehydrate } from '@reduxjs/toolkit/query'
import { api } from '../../../../lib/api'
import { makeStore } from '../../../../lib/store'

export const dynamic = 'force-dynamic'

/** Uses the API file, which imports `query/react`, inside a Server Component. */
export default async function ServerImportPage() {
  const store = makeStore()
  await store.dispatch(api.endpoints.getProbe.initiate('server-import'))
  const payload = store.dispatch(dehydrate(api))
  return <pre data-testid="payload">{JSON.stringify(payload)}</pre>
}
