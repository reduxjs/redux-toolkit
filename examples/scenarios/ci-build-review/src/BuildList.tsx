import { useReadQuery } from '@reduxjs/toolkit/query/react'
import type { TypedInfiniteQueryRef } from '@reduxjs/toolkit/query/react'
import { useEffect, useEffectEvent, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import type { BuildFilters, BuildPage } from './types.ts'

interface BuildListProps {
  buildsRef: TypedInfiniteQueryRef<BuildPage, BuildFilters, number>
  isPending: boolean
  selectedId: string | undefined
}

export function BuildList({
  buildsRef,
  isPending,
  selectedId,
}: BuildListProps) {
  const { data, fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } =
    useReadQuery(buildsRef)
  const { search } = useLocation()
  const sentinelRef = useRef<HTMLDivElement>(null)
  const canLoadMore =
    hasNextPage && !isFetching && !isPending && !isFetchNextPageError
  const loadMore = useEffectEvent(() => {
    fetchNextPage()
  })

  useEffect(() => {
    if (!canLoadMore || !sentinelRef.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) loadMore()
    })
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [canLoadMore])

  const builds = data.pages.flatMap((page) => page.builds)

  return (
    <div
      data-testid="build-list"
      data-pending={isPending}
      className={isPending ? 'pending' : undefined}
    >
      {builds.length === 0 && <p>No builds match these filters.</p>}
      <ul>
        {builds.map((build) => (
          <li key={build.id}>
            <Link
              className="row"
              to={{ pathname: `/builds/${build.id}`, search }}
              aria-current={build.id === selectedId ? 'page' : undefined}
            >
              <span>
                {build.id} {build.title}
              </span>
              <span>{build.status}</span>
            </Link>
          </li>
        ))}
      </ul>
      {isFetchNextPageError && (
        <p role="alert">
          Load more failed.{' '}
          <button onClick={() => fetchNextPage()}>Load more again</button>
        </p>
      )}
      <div ref={sentinelRef}>
        {hasNextPage ? 'Loading more…' : 'End of list'}
      </div>
    </div>
  )
}
