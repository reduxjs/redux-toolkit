'use client'

import { Suspense } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { useDispatch } from 'react-redux'
import { useReadQuery, type TypedQueryRef } from '@reduxjs/toolkit/query/react'
import { api, type Satisfaction } from '../../../lib/api'
import type { AppDispatch } from '../../../lib/store'

export function SatisfactionPanel({ customerId }: { customerId: string }) {
  const dispatch = useDispatch<AppDispatch>()
  const [scoreRef] = api.endpoints.getSatisfaction.useStartQuery(customerId)

  return (
    <ErrorBoundary
      resetKeys={[customerId]}
      onReset={() =>
        dispatch(api.util.resetQueryError('getSatisfaction', customerId))
      }
      fallbackRender={({ resetErrorBoundary }) => (
        <div>
          <p>Could not load satisfaction</p>
          <button onClick={resetErrorBoundary}>Try again</button>
        </div>
      )}
    >
      <Suspense fallback={<p>Loading satisfaction</p>}>
        <Score scoreRef={scoreRef} />
      </Suspense>
    </ErrorBoundary>
  )
}

function Score({
  scoreRef,
}: {
  scoreRef: TypedQueryRef<Satisfaction, string>
}) {
  const { data } = useReadQuery(scoreRef)
  return <p data-testid="score">{data.score}% satisfied</p>
}
