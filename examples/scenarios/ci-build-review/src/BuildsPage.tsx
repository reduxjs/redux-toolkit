import { Suspense, useDeferredValue } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { useParams } from 'react-router'
import { api } from './api.ts'
import { BuildList } from './BuildList.tsx'
import { DetailPane } from './DetailPane.tsx'
import { ErrorPanel } from './ErrorPanel.tsx'
import { FilterBar } from './FilterBar.tsx'
import { useBuildFilters } from './filters.ts'
import { useAppDispatch } from './store.ts'

export function BuildsPage() {
  const { buildId } = useParams()
  const { filters, setFilters } = useBuildFilters()
  const dispatch = useAppDispatch()
  const [buildsRef] = api.endpoints.getBuilds.useStartInfiniteQuery(filters)
  // The URL updates urgently, so defer the ref to keep the old rows on screen.
  const shownBuildsRef = useDeferredValue(buildsRef)

  return (
    <main>
      <FilterBar filters={filters} onChange={setFilters} />
      <section aria-label="Builds">
        <ErrorBoundary
          resetKeys={[shownBuildsRef]}
          onReset={() =>
            dispatch(api.util.resetQueryError('getBuilds', filters))
          }
          fallbackRender={(props) => (
            <ErrorPanel {...props} what="build list" />
          )}
        >
          <Suspense
            fallback={
              <p className="skeleton" data-testid="list-skeleton">
                Loading builds…
              </p>
            }
          >
            <BuildList
              buildsRef={shownBuildsRef}
              isPending={shownBuildsRef !== buildsRef}
              selectedId={buildId}
            />
          </Suspense>
        </ErrorBoundary>
      </section>
      <section aria-label="Build">
        {buildId ? (
          <DetailPane key={buildId} buildId={buildId} />
        ) : (
          <p>Select a build to see its details.</p>
        )}
      </section>
    </main>
  )
}
