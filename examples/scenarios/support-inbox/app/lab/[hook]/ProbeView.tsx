'use client'

import { Suspense, useEffect, type ReactNode } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { useDispatch } from 'react-redux'
import { useReadQuery, type TypedQueryRef } from '@reduxjs/toolkit/query/react'
import { api, type Probe } from '../../../lib/api'
import type { AppDispatch } from '../../../lib/store'

export function ProbeView({
  hook,
  probeKey,
}: {
  hook: string
  probeKey: string
}) {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true'
  }, [])
  return (
    <div data-testid="probe">
      {hook === 'query' && <QueryProbe probeKey={probeKey} />}
      {hook === 'query-below-suspense' && (
        <Suspense fallback={<p>Boundary</p>}>
          <QueryProbe probeKey={probeKey} />
        </Suspense>
      )}
      {hook === 'start' && <StartProbe probeKey={probeKey} />}
      {hook === 'suspense' && (
        <Boundaries probeKey={probeKey}>
          <SuspenseProbe probeKey={probeKey} />
        </Boundaries>
      )}
    </div>
  )
}

function Boundaries({
  probeKey,
  children,
}: {
  probeKey: string
  children: ReactNode
}) {
  const dispatch = useDispatch<AppDispatch>()
  return (
    <ErrorBoundary
      onReset={() => dispatch(api.util.resetQueryError('getProbe', probeKey))}
      fallbackRender={({ resetErrorBoundary }) => (
        <button onClick={resetErrorBoundary}>Error, retry</button>
      )}
    >
      <Suspense fallback={<p>Loading</p>}>{children}</Suspense>
    </ErrorBoundary>
  )
}

function QueryProbe({ probeKey }: { probeKey: string }) {
  const { data, isError, refetch } = api.useGetProbeQuery(probeKey)
  if (data) return <p>Data {data.key}</p>
  if (isError) return <button onClick={refetch}>Error, retry</button>
  return <p>Loading</p>
}

function SuspenseProbe({ probeKey }: { probeKey: string }) {
  const { data } = api.useSuspenseGetProbeQuery(probeKey)
  return <p>Data {data.key}</p>
}

function StartProbe({ probeKey }: { probeKey: string }) {
  const [probeRef] = api.endpoints.getProbe.useStartQuery(probeKey)
  return (
    <Boundaries probeKey={probeKey}>
      <ReadProbe probeRef={probeRef} />
    </Boundaries>
  )
}

function ReadProbe({ probeRef }: { probeRef: TypedQueryRef<Probe, string> }) {
  const { data } = useReadQuery(probeRef)
  return <p>Data {data.key}</p>
}
