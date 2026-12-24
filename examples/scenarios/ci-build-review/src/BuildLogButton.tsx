import { useReadQuery } from '@reduxjs/toolkit/query/react'
import type { TypedQueryRef } from '@reduxjs/toolkit/query/react'
import { Suspense, useState } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { api } from './api.ts'
import { ErrorPanel } from './ErrorPanel.tsx'
import { useAppDispatch } from './store.ts'
import type { BuildLog } from './types.ts'

export function BuildLogButton({ buildId }: { buildId: string }) {
  const dispatch = useAppDispatch()
  const [logRef, setLogRef] = useState<TypedQueryRef<BuildLog, string>>()
  const startLog = () => dispatch(api.endpoints.getBuildLog.startQuery(buildId))

  return (
    <>
      <button
        onMouseEnter={startLog}
        onFocus={startLog}
        onClick={() => setLogRef(startLog())}
      >
        View log
      </button>
      {logRef && (
        <div role="dialog" aria-label="Build log">
          <button onClick={() => setLogRef(undefined)}>Close</button>
          <ErrorBoundary
            onReset={() =>
              dispatch(api.util.resetQueryError('getBuildLog', buildId))
            }
            fallbackRender={(props) => <ErrorPanel {...props} what="log" />}
          >
            <Suspense
              fallback={
                <p className="skeleton" data-testid="log-skeleton">
                  Loading log…
                </p>
              }
            >
              <LogLines logRef={logRef} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
    </>
  )
}

function LogLines({ logRef }: { logRef: TypedQueryRef<BuildLog, string> }) {
  const { data } = useReadQuery(logRef)
  return <pre>{data.lines.join('\n')}</pre>
}
