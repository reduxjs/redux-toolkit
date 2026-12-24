'use client'

import Link from 'next/link'
import { api } from '../lib/api'

export function Header() {
  const { data: me } = api.useGetMeQuery()
  const { data: inbox } = api.useGetInboxQuery()
  const unread = inbox?.filter((row) => row.unread).length
  return (
    <header>
      <Link href="/">Inbox</Link>{' '}
      <span data-testid="agent">{me?.name ?? 'Loading'}</span>{' '}
      <span data-testid="unread">{unread ?? '?'} unread</span>
    </header>
  )
}

export function InboxList() {
  const { data: inbox } = api.useGetInboxQuery()
  if (!inbox) return <p>Loading inbox</p>
  return (
    <ul data-testid="inbox">
      {inbox.map((row) => (
        <li key={row.id}>
          <Link href={`/tickets/${row.id}`}>{row.subject}</Link>:{' '}
          {row.lastMessage}
        </li>
      ))}
    </ul>
  )
}
