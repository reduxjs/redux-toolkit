import { useDeferredValue, useState } from 'react'
import { api, useSuspenseGetAuditQuery } from '../api'
import { AuditTable } from '../shared/audit'
import { Dimmed } from '../shared/ui'
import { selectEnvironment, useAppDispatch, useAppSelector } from '../store'
import type { Environment } from '../types'
import { QueryBoundary } from './QueryBoundary'

export function AuditScreen() {
  const env = useAppSelector(selectEnvironment)
  const deferredEnv = useDeferredValue(env)
  const dispatch = useAppDispatch()
  const [paused, setPaused] = useState(false)

  return (
    <>
      <h1>Audit log</h1>
      <button onClick={() => setPaused(!paused)}>
        {paused ? 'Resume' : 'Pause'}
      </button>
      <QueryBoundary
        name="audit"
        resetKey={deferredEnv}
        onRetry={() =>
          dispatch(api.util.resetQueryError('getAudit', deferredEnv))
        }
      >
        <AuditLog
          env={deferredEnv}
          stale={env !== deferredEnv}
          paused={paused}
        />
      </QueryBoundary>
    </>
  )
}

function AuditLog({
  env,
  stale,
  paused,
}: {
  env: Environment
  stale: boolean
  paused: boolean
}) {
  const { data, isFetching, isError } = useSuspenseGetAuditQuery(env, {
    pollingInterval: paused ? 0 : 2000,
  })
  return (
    <Dimmed when={stale} name="audit">
      {isFetching && !stale && (
        <small data-testid="audit-polling">Updating</small>
      )}
      {isError && <small role="status">Last update failed</small>}
      <AuditTable entries={data} />
    </Dimmed>
  )
}
