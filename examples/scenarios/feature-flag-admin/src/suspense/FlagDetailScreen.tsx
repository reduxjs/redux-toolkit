import { useDeferredValue } from 'react'
import { useReadQuery } from '@reduxjs/toolkit/query/react'
import type { TypedQueryRef } from '@reduxjs/toolkit/query/react'
import { api, useSuspenseGetRulesQuery } from '../api'
import type { FlagArg } from '../api'
import { FlagSummary, RulesTable, UsageView } from '../shared/flags'
import { Dimmed } from '../shared/ui'
import { selectEnvironment, useAppDispatch, useAppSelector } from '../store'
import type { Environment, Flag, Segment, Usage } from '../types'
import { QueryBoundary } from './QueryBoundary'

export function FlagDetailScreen({ flagKey }: { flagKey: string }) {
  const env = useAppSelector(selectEnvironment)
  const deferredEnv = useDeferredValue(env)
  const dispatch = useAppDispatch()
  const flagArg: FlagArg = { env: deferredEnv, key: flagKey }

  const [currentFlagRef] = api.endpoints.getFlag.useStartQuery({
    env,
    key: flagKey,
  })
  const [currentSegmentsRef] = api.endpoints.getSegments.useStartQuery(env)
  const [currentUsageRef] = api.endpoints.getUsage.useStartQuery({
    env,
    key: flagKey,
  })
  const flagRef = useDeferredValue(currentFlagRef)
  const segmentsRef = useDeferredValue(currentSegmentsRef)
  const usageRef = useDeferredValue(currentUsageRef)

  return (
    <QueryBoundary
      name="detail"
      resetKey={deferredEnv}
      onRetry={() => dispatch(api.util.resetQueryError('getFlag', flagArg))}
    >
      <FlagDetail
        flagRef={flagRef}
        segmentsRef={segmentsRef}
        usageRef={usageRef}
        stale={env !== deferredEnv}
      />
    </QueryBoundary>
  )
}

function FlagDetail({
  flagRef,
  segmentsRef,
  usageRef,
  stale,
}: {
  flagRef: TypedQueryRef<Flag, FlagArg>
  segmentsRef: TypedQueryRef<Segment[], Environment>
  usageRef: TypedQueryRef<Usage, FlagArg>
  stale: boolean
}) {
  const dispatch = useAppDispatch()
  const { data: flag } = useReadQuery(flagRef)
  const { env, key, rulesetId } = flag

  // The panels are keyed by environment so that a new environment gets new
  // boundaries. Without the key, a slow panel holds back the whole page.
  return (
    <Dimmed when={stale} name="detail">
      <FlagSummary key={`summary-${env}`} flag={flag} stale={stale} />
      <h3>Targeting rules</h3>
      <QueryBoundary
        key={`rules-${env}`}
        name="rules"
        resetKey={env}
        onRetry={() => {
          dispatch(api.util.resetQueryError('getRules', { env, rulesetId }))
          dispatch(api.util.resetQueryError('getSegments', env))
        }}
      >
        <RulesPanel flag={flag} segmentsRef={segmentsRef} />
      </QueryBoundary>
      <h3>Usage</h3>
      <QueryBoundary
        key={`usage-${env}`}
        name="usage"
        resetKey={env}
        onRetry={() =>
          dispatch(api.util.resetQueryError('getUsage', { env, key }))
        }
      >
        <UsagePanel usageRef={usageRef} />
      </QueryBoundary>
    </Dimmed>
  )
}

function RulesPanel({
  flag,
  segmentsRef,
}: {
  flag: Flag
  segmentsRef: TypedQueryRef<Segment[], Environment>
}) {
  const { data: rules } = useSuspenseGetRulesQuery({
    env: flag.env,
    rulesetId: flag.rulesetId,
  })
  const { data: segments } = useReadQuery(segmentsRef)
  return <RulesTable rules={rules} segments={segments} />
}

function UsagePanel({
  usageRef,
}: {
  usageRef: TypedQueryRef<Usage, FlagArg>
}) {
  const { data } = useReadQuery(usageRef)
  return <UsageView usage={data} />
}