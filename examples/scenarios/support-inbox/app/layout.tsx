import type { ReactNode } from 'react'
import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import type { Agent, api, InboxRow } from '../lib/api'
import { fetchBackend, getAgentId } from '../lib/backend'
import { signIn, signOut } from './actions'
import { Header, InboxList } from './Inbox'
import { HydrateApi } from './HydrateApi'
import { RefreshButton } from './RefreshButton'
import { StoreProvider } from './StoreProvider'

export default async function RootLayout({
  children,
}: {
  children: ReactNode
}) {
  const agentId = await getAgentId()

  return (
    <html lang="en">
      <body>
        {agentId ? (
          <SignedIn agentId={agentId}>{children}</SignedIn>
        ) : (
          <SignIn />
        )}
      </body>
    </html>
  )
}

function SignIn() {
  return (
    <form action={signIn}>
      <h1>Sign in</h1>
      <button name="agent" value="alice">
        Alice
      </button>
      <button name="agent" value="bob">
        Bob
      </button>
    </form>
  )
}

async function SignedIn({
  agentId,
  children,
}: {
  agentId: string
  children: ReactNode
}) {
  const [me, inbox] = await Promise.all([
    fetchBackend<Agent>('me'),
    fetchBackend<InboxRow[]>('inbox'),
  ])
  const now = Date.now()
  const payload: DehydratedStateFromApi<typeof api> = {
    version: 1,
    reducerPath: 'api',
    queries: [
      {
        endpointName: 'getMe',
        originalArgs: undefined,
        status: 'fulfilled',
        data: me,
        fulfilledTimeStamp: now,
      },
      {
        endpointName: 'getInbox',
        originalArgs: undefined,
        status: 'fulfilled',
        data: inbox,
        fulfilledTimeStamp: now,
      },
    ],
  }

  return (
    // The key gives each signed-in agent a new store
    <StoreProvider key={agentId}>
      <HydrateApi payload={payload}>
        <Header />
        <RefreshButton />
        <form action={signOut}>
          <button>Sign out</button>
        </form>
        <InboxList />
        <main>{children}</main>
      </HydrateApi>
    </StoreProvider>
  )
}
