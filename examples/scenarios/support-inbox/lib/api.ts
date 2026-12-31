import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'

export type Agent = { id: string; name: string }
export type InboxRow = {
  id: number
  subject: string
  unread: boolean
  lastMessage: string
}
export type Message = { id: number; from: string; text: string }
export type Ticket = {
  id: number
  subject: string
  customerId: string
  unread: boolean
  messages: Message[]
}
export type Satisfaction = { score: number }
export type Probe = { key: string }

const isServer = typeof window === 'undefined'

export const api = createApi({
  baseQuery: fetchBaseQuery({
    // The browser goes through a Next rewrite, which forwards its cookie
    baseUrl: isServer ? 'http://localhost:4330/' : '/backend/',
    headers: { 'x-source': isServer ? 'ssr' : 'browser' },
  }),
  tagTypes: ['Ticket', 'Inbox'],
  endpoints: (build) => ({
    getMe: build.query<Agent, void>({ query: () => 'me' }),
    getInbox: build.query<InboxRow[], void>({
      query: () => 'inbox',
      providesTags: ['Inbox'],
    }),
    getTicket: build.query<Ticket, number>({
      query: (id) => `tickets/${id}`,
      providesTags: (_result, _error, id) => [{ type: 'Ticket', id }],
    }),
    getHistory: build.query<string[], string>({
      query: (customerId) => `customers/${customerId}/history`,
    }),
    getSatisfaction: build.query<Satisfaction, string>({
      query: (customerId) => `customers/${customerId}/satisfaction`,
    }),
    reply: build.mutation<Ticket, { id: number; text: string }>({
      query: ({ id, text }) => ({
        url: `tickets/${id}/replies`,
        method: 'POST',
        body: { text },
      }),
      invalidatesTags: (_result, _error, { id }) => [
        'Inbox',
        { type: 'Ticket', id },
      ],
    }),
    getProbe: build.query<Probe, string>({ query: (key) => `probe/${key}` }),
  }),
})
