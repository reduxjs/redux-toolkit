import { useState } from 'react'
import { useGetAuditQuery } from '../api'
import { AuditTable } from '../shared/audit'
import { Dimmed, ErrorPanel, Skeleton } from '../shared/ui'
import { selectEnvironment, useAppSelector } from '../store'

export function AuditScreen() {
  const env = useAppSelector(selectEnvironment)
  const [paused, setPaused] = useState(false)
  const { data, currentData, isLoading, isFetching, isError, error, refetch } =
    useGetAuditQuery(env, { pollingInterval: paused ? 0 : 2000 })
  const stale = data !== currentData

  let content
  if (isLoading) content = <Skeleton name="audit" />
  else if (isError && !currentData)
    content = <ErrorPanel name="audit" error={error} onRetry={refetch} />
  else if (data)
    content = (
      <Dimmed when={stale} name="audit">
        {isFetching && !stale && (
          <small data-testid="audit-polling">Updating</small>
        )}
        {isError && <small role="status">Last update failed</small>}
        <AuditTable entries={data} />
      </Dimmed>
    )

  return (
    <>
      <h1>Audit log</h1>
      <button onClick={() => setPaused(!paused)}>
        {paused ? 'Resume' : 'Pause'}
      </button>
      {content}
    </>
  )
}
