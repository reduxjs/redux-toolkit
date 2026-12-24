import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type {
  AuditEntry,
  Environment,
  Flag,
  Rule,
  Segment,
  Usage,
} from './types'

export interface FlagsArg {
  env: Environment
  search: string
}

export interface FlagArg {
  env: Environment
  key: string
}

const flagTag = ({ env, key }: FlagArg) =>
  ({ type: 'Flag', id: `${env}/${key}` }) as const

export const api = createApi({
  baseQuery: fetchBaseQuery({ baseUrl: '/api/environments/' }),
  tagTypes: ['Flag', 'Audit'],
  endpoints: (build) => ({
    getFlags: build.query<Flag[], FlagsArg>({
      query: ({ env, search }) => ({
        url: `${env}/flags`,
        params: search ? { search } : undefined,
      }),
      providesTags: (flags = []) => flags.map(flagTag),
    }),
    getFlag: build.query<Flag, FlagArg>({
      query: ({ env, key }) => `${env}/flags/${key}`,
      providesTags: (_flag, _error, arg) => [flagTag(arg)],
    }),
    getRules: build.query<Rule[], { env: Environment; rulesetId: string }>({
      query: ({ env, rulesetId }) => `${env}/rulesets/${rulesetId}`,
    }),
    getSegments: build.query<Segment[], Environment>({
      query: (env) => `${env}/segments`,
    }),
    getUsage: build.query<Usage, FlagArg>({
      query: ({ env, key }) => `${env}/flags/${key}/usage`,
    }),
    getAudit: build.query<AuditEntry[], Environment>({
      query: (env) => `${env}/audit`,
      providesTags: ['Audit'],
    }),
    updateFlag: build.mutation<
      Flag,
      FlagArg & { patch: Partial<Pick<Flag, 'enabled' | 'description'>> }
    >({
      query: ({ env, key, patch }) => ({
        url: `${env}/flags/${key}`,
        method: 'PATCH',
        body: patch,
      }),
      invalidatesTags: (_flag, error, arg) =>
        error ? [] : [flagTag(arg), 'Audit'],
      async onQueryStarted(arg, { dispatch, getState, queryFulfilled }) {
        const { env, key, patch } = arg
        const cached = api.util.selectInvalidatedBy(getState(), [flagTag(arg)])
        const undo = cached.map((entry) => {
          if (entry.endpointName === 'getFlags') {
            return dispatch(
              api.util.updateQueryData(
                'getFlags',
                entry.originalArgs as FlagsArg,
                (flags) => {
                  const flag = flags.find((f) => f.key === key)
                  if (flag) Object.assign(flag, patch)
                },
              ),
            ).undo
          }
          return dispatch(
            api.util.updateQueryData('getFlag', { env, key }, (flag) => {
              Object.assign(flag, patch)
            }),
          ).undo
        })
        try {
          await queryFulfilled
        } catch {
          undo.forEach((fn) => fn())
        }
      },
    }),
  }),
})

export const {
  useGetFlagsQuery,
  useGetFlagQuery,
  useGetRulesQuery,
  useGetSegmentsQuery,
  useGetUsageQuery,
  useGetAuditQuery,
  useUpdateFlagMutation,
  useSuspenseGetAuditQuery,
  useSuspenseGetFlagsQuery,
  useSuspenseGetRulesQuery,
} = api
