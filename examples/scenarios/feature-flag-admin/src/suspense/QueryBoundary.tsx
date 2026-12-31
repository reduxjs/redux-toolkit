import type { ReactNode } from 'react'
import { Suspense } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { ErrorPanel, Skeleton } from '../shared/ui'

/**
 * `resetKey` clears the error when the query argument changes. It must be the
 * same value the children read with. Resetting on a newer value resends the old
 * failed request and shows the skeleton.
 */
export function QueryBoundary({
  name,
  resetKey,
  onRetry,
  children,
}: {
  name: string
  resetKey: string
  onRetry: () => void
  children: ReactNode
}) {
  return (
    <ErrorBoundary
      resetKeys={[resetKey]}
      onReset={onRetry}
      fallbackRender={({ error, resetErrorBoundary }) => (
        <ErrorPanel name={name} error={error} onRetry={resetErrorBoundary} />
      )}
    >
      <Suspense fallback={<Skeleton name={name} />}>{children}</Suspense>
    </ErrorBoundary>
  )
}
