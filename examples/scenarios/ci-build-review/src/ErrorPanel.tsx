import type { FallbackProps } from 'react-error-boundary'

const getStatus = (error: unknown) =>
  typeof error === 'object' && error !== null && 'status' in error
    ? error.status
    : undefined

export function ErrorPanel({
  error,
  resetErrorBoundary,
  what,
}: FallbackProps & { what: string }) {
  if (getStatus(error) === 404) {
    return <p role="alert">This {what} no longer exists.</p>
  }
  return (
    <div role="alert">
      <p>Could not load the {what}.</p>
      <button onClick={resetErrorBoundary}>Try again</button>
    </div>
  )
}
