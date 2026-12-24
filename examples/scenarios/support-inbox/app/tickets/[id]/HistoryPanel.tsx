'use client'

import { api } from '../../../lib/api'

export function HistoryPanel({ customerId }: { customerId: string }) {
  const { data: orders } = api.useSuspenseGetHistoryQuery(customerId)
  return (
    <ul data-testid="history">
      {orders.map((order) => (
        <li key={order}>{order}</li>
      ))}
    </ul>
  )
}
