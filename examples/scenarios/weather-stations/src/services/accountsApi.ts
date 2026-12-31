import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { API_URL } from '../config'

export type User = { id: string; name: string }
export type SavedStation = { stationId: string; note: string }

/** Passed to the store as the thunk `extraArgument`. */
export type RequestContext = { cookie?: string }

export const accountsApi = createApi({
  reducerPath: 'accountsApi',
  baseQuery: fetchBaseQuery({
    baseUrl: API_URL,
    credentials: 'include',
    prepareHeaders: (headers, { extra }) => {
      // The browser adds its own cookies. On the server they come from the page request.
      const { cookie } = extra as RequestContext
      if (cookie) headers.set('cookie', cookie)
    },
  }),
  tagTypes: ['Saved'],
  endpoints: (build) => ({
    getSession: build.query<User | null, void>({
      query: () => 'me',
    }),
    getSaved: build.query<SavedStation[], void>({
      query: () => 'saved',
      providesTags: ['Saved'],
    }),
    saveStation: build.mutation<SavedStation[], string>({
      query: (id) => ({ url: `saved/${id}`, method: 'POST' }),
      invalidatesTags: ['Saved'],
    }),
    signIn: build.mutation<null, string>({
      query: (user) => ({ url: 'sign-in', method: 'POST', body: { user } }),
    }),
    signOut: build.mutation<null, void>({
      query: () => ({ url: 'sign-out', method: 'POST' }),
    }),
  }),
})

export const {
  useGetSessionQuery,
  useGetSavedQuery,
  useSaveStationMutation,
  useSignInMutation,
  useSignOutMutation,
} = accountsApi
