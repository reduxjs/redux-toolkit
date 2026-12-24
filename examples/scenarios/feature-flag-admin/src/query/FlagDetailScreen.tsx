import { skipToken } from '@reduxjs/toolkit/query/react'
import {
  useGetFlagQuery,
  useGetRulesQuery,
  useGetSegmentsQuery,
  useGetUsageQuery,
} from '../api'
import { FlagSummary, RulesTable, UsageView } from '../shared/flags'
import { Dimmed, ErrorPanel, Skeleton } from '../shared/ui'
import { selectEnvironment, useAppSelector } from '../store'
import type { Environment, Rule } from '../types'

export function FlagDetailScreen({ flagKey }: { flagKey: string }) {
  const env = useAppSelector(selectEnvironment)
  const flagResult = useGetFlagQuery({ env, key: flagKey })
  const flag = flagResult.data
  const stale = flag !== flagResult.currentData
  const { data: rules } = useGetRulesQuery(
    flag ? { env: flag.env, rulesetId: flag.rulesetId } : skipToken,
  )

  if (flagResult.isLoading) return <Skeleton name="detail" />
  if (flagResult.isError && !flagResult.currentData) {
    return (
      <ErrorPanel
        name="detail"
        error={flagResult.error}
        onRetry={flagResult.refetch}
      />
    )
  }
  if (!flag) return null

  return (
    <Dimmed when={stale} name="detail">
      <FlagSummary key={flag.env} flag={flag} stale={stale} />
      <h3>Targeting rules</h3>
      <RulesPanel env={env} rules={rules} />
      <h3>Usage</h3>
      <UsagePanel env={env} flagKey={flagKey} />
    </Dimmed>
  )
}

function RulesPanel({
  env,
  rules,
}: {
  env: Environment
  rules: Rule[] | undefined
}) {
  const { data: segments } = useGetSegmentsQuery(env)
  if (!rules || !segments) return <Skeleton name="rules" />
  return <RulesTable rules={rules} segments={segments} />
}

function UsagePanel({ env, flagKey }: { env: Environment; flagKey: string }) {
  const { data, currentData, isError, isFetching, error, refetch } =
    useGetUsageQuery({ env, key: flagKey })
  if (isError && !currentData && !isFetching) {
    return <ErrorPanel name="usage" error={error} onRetry={refetch} />
  }
  if (!data) return <Skeleton name="usage" />
  return <UsageView usage={data} />
}
