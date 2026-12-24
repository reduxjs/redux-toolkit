import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import type { api, Probe } from '../../../lib/api'
import { fetchBackend } from '../../../lib/backend'
import { HydrateApi } from '../../HydrateApi'
import { ProbeView } from './ProbeView'

type Payload = DehydratedStateFromApi<typeof api>

/** `/lab/query?key=a&state=pending`: one hydrated entry, read by one kind of hook. */
export default async function LabPage({
  params,
  searchParams,
}: {
  params: Promise<{ hook: string }>
  searchParams: Promise<{ key: string; state: string }>
}) {
  const { hook } = await params
  const { key, state } = await searchParams
  const startedTimeStamp = Date.now()
  const result = fetchBackend<Probe>(`probe/${key}`).then(
    (data) => ({ data }),
    () => ({ error: { message: 'Probe failed' } }),
  )

  const base = {
    endpointName: 'getProbe',
    originalArgs: key,
    startedTimeStamp,
  } as const
  let entry: Payload['queries'][number]
  if (state === 'pending') {
    entry = { ...base, status: 'pending', promise: result }
  } else {
    const settled = await result
    entry =
      'data' in settled
        ? {
            ...base,
            status: 'fulfilled',
            data: settled.data,
            fulfilledTimeStamp: Date.now(),
          }
        : { ...base, status: 'rejected', error: settled.error }
  }

  return (
    <HydrateApi payload={{ version: 1, reducerPath: 'api', queries: [entry] }}>
      <ProbeView hook={hook} probeKey={key} />
    </HydrateApi>
  )
}
