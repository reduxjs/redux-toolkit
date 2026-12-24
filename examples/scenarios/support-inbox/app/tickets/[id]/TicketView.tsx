'use client'

import { useState } from 'react'
import { api } from '../../../lib/api'

/** `maxAge` (seconds) refetches a ticket that is older than that when this mounts. */
export function TicketView({ id, maxAge }: { id: number; maxAge?: number }) {
  // Awaited on the server, so this has data on its first render. Nothing to suspend on.
  const { data: ticket } = api.useGetTicketQuery(id, {
    refetchOnMountOrArgChange: maxAge,
  })
  if (!ticket) return <p>Loading ticket</p>
  return (
    <article>
      <h1>{ticket.subject}</h1>
      <ol data-testid="messages">
        {ticket.messages.map((message) => (
          <li key={message.id}>
            {message.from}: {message.text}
          </li>
        ))}
      </ol>
      <ReplyForm key={id} id={id} />
    </article>
  )
}

function ReplyForm({ id }: { id: number }) {
  const [text, setText] = useState('')
  const [reply, { isLoading, isError }] = api.useReplyMutation()
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const result = await reply({ id, text })
        if (!result.error) setText('')
      }}
    >
      <input
        aria-label="Reply"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button disabled={isLoading || !text}>Send</button>
      {isError && <p>Could not send the reply</p>}
    </form>
  )
}
