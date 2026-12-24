import { Suspense } from 'react'
import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import type { api, Satisfaction, Ticket } from '../../../lib/api'
import { fetchBackend } from '../../../lib/backend'
import { HydrateApi } from '../../HydrateApi'
import { HistoryPanel } from './HistoryPanel'
import { SatisfactionPanel } from './SatisfactionPanel'
import { TicketView } from './TicketView'

export default async function TicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ maxAge?: string }>
}) {
  const id = Number((await params).id)
  const { maxAge } = await searchParams
  const ticket = await fetchBackend<Ticket>(`tickets/${id}`)
  const loadedAt = Date.now()
  const { customerId } = ticket

  const payload: DehydratedStateFromApi<typeof api> = {
    version: 1,
    reducerPath: 'api',
    queries: [
      {
        endpointName: 'getTicket',
        originalArgs: id,
        status: 'fulfilled',
        data: ticket,
        fulfilledTimeStamp: loadedAt,
      },
      {
        endpointName: 'getHistory',
        originalArgs: customerId,
        startedTimeStamp: loadedAt,
        status: 'pending',
        promise: fetchBackend<string[]>(`customers/${customerId}/history`).then(
          (data) => ({ data }),
          () => ({ error: { message: 'Could not load history' } }),
        ),
      },
      {
        endpointName: 'getSatisfaction',
        originalArgs: customerId,
        startedTimeStamp: loadedAt,
        status: 'pending',
        promise: fetchBackend<Satisfaction>(
          `customers/${customerId}/satisfaction`,
        ).then(
          (data) => ({ data }),
          () => ({ error: { message: 'Could not load satisfaction' } }),
        ),
      },
    ],
  }

  return (
    <HydrateApi payload={payload}>
      <TicketView id={id} maxAge={maxAge ? Number(maxAge) : undefined} />
      <h2>Customer history</h2>
      <Suspense fallback={<p>Loading history</p>}>
        <HistoryPanel customerId={customerId} />
      </Suspense>
      <h2>Satisfaction</h2>
      <SatisfactionPanel customerId={customerId} />
    </HydrateApi>
  )
}
