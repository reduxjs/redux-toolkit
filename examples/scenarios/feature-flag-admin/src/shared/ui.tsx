import type { ReactNode } from 'react'

export function Skeleton({ name }: { name: string }) {
  return (
    <p className="skeleton" data-testid={`${name}-skeleton`}>
      Loading…
    </p>
  )
}

export function Dimmed({
  when,
  name,
  children,
}: {
  when: boolean
  name: string
  children: ReactNode
}) {
  return (
    <div style={{ opacity: when ? 0.5 : 1 }} aria-busy={when}>
      {when && <small data-testid={`${name}-stale`}>Updating…</small>}
      {children}
    </div>
  )
}

export function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    return error.status === 404 ? 'Not found' : `Failed (${error.status})`
  }
  return 'Something went wrong'
}

export function ErrorPanel({
  name,
  error,
  onRetry,
}: {
  name: string
  error: unknown
  onRetry: () => void
}) {
  return (
    <div role="alert" data-testid={`${name}-error`}>
      {errorMessage(error)} <button onClick={onRetry}>Retry</button>
    </div>
  )
}
