import { useReadQuery } from '@reduxjs/toolkit/query/react'
import type { TypedQueryRef } from '@reduxjs/toolkit/query/react'
import { Suspense } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { api } from './api.ts'
import { BuildLogButton } from './BuildLogButton.tsx'
import { ErrorPanel } from './ErrorPanel.tsx'
import { useAppDispatch } from './store.ts'
import type { BuildDetails, TestResults } from './types.ts'

export function DetailPane({ buildId }: { buildId: string }) {
  const dispatch = useAppDispatch()
  const [buildRef] = api.endpoints.getBuild.useStartQuery(buildId)
  const [testsRef] = api.endpoints.getTestResults.useStartQuery(buildId)

  return (
    <ErrorBoundary
      onReset={() => dispatch(api.util.resetQueryError('getBuild', buildId))}
      fallbackRender={(props) => <ErrorPanel {...props} what="build" />}
    >
      <Suspense
        fallback={
          <p className="skeleton" data-testid="build-skeleton">
            Loading build…
          </p>
        }
      >
        <BuildHeader buildRef={buildRef} />
        <ErrorBoundary
          onReset={() =>
            dispatch(api.util.resetQueryError('getTestResults', buildId))
          }
          fallbackRender={(props) => (
            <ErrorPanel {...props} what="test results" />
          )}
        >
          <Suspense
            fallback={
              <p className="skeleton" data-testid="tests-skeleton">
                Loading test results…
              </p>
            }
          >
            <TestResultsPanel testsRef={testsRef} />
          </Suspense>
        </ErrorBoundary>
      </Suspense>
    </ErrorBoundary>
  )
}

function BuildHeader({
  buildRef,
}: {
  buildRef: TypedQueryRef<BuildDetails, string>
}) {
  const { data: build, isError } = useReadQuery(buildRef)
  const [rerunBuild, { isLoading, isError: rerunFailed }] =
    api.useRerunBuildMutation()

  return (
    <div data-testid="build-header">
      <h1>{build.title}</h1>
      <p>
        {build.id}: {build.status}, attempt {build.attempt}, {build.commit} by{' '}
        {build.author}
      </p>
      <button disabled={isLoading} onClick={() => rerunBuild(build.id)}>
        Rerun build
      </button>{' '}
      <BuildLogButton buildId={build.id} />
      {rerunFailed && <p role="alert">Could not rerun the build.</p>}
      {isError && <p role="status">Could not refresh this build.</p>}
    </div>
  )
}

function TestResultsPanel({
  testsRef,
}: {
  testsRef: TypedQueryRef<TestResults, string>
}) {
  const { data: results } = useReadQuery(testsRef)

  return (
    <div data-testid="test-results">
      <h2>Test results for attempt {results.attempt}</h2>
      <p>
        {results.passed} passed, {results.failed} failed
      </p>
      <ul>
        {results.failures.map((failure) => (
          <li key={failure.name}>
            {failure.name}: {failure.message}
          </li>
        ))}
      </ul>
    </div>
  )
}
