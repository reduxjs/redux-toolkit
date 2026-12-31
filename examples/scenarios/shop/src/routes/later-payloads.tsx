import { Suspense, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { hydrate, type DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import { ErrorBoundary } from 'react-error-boundary'
import { fetchFirstPage, startReviews } from '../serverFunctions'
import { api } from '../store/api'
import { hydrateKeepingLongerLists } from '../store/hydrateKeepingLongerLists'
import { useAppDispatch } from '../store/store'

type Payload = DehydratedStateFromApi<typeof api>

/** Payloads that arrive after the page has loaded, from server functions. */
export const Route = createFileRoute('/later-payloads')({
  loader: async ({ context }) => {
    await context.store.dispatch(
      api.endpoints.getProducts.initiate('teas', { subscribe: false }),
    )
  },
  component: LaterPayloads,
})

function LaterPayloads() {
  const dispatch = useAppDispatch()
  const [showReviews, setShowReviews] = useState(false)
  const { data, fetchNextPage, hasNextPage } =
    api.useSuspenseGetProductsInfiniteQuery('teas')

  const refresh = async (keepLongerList: boolean) => {
    const payload = (await fetchFirstPage({ data: 'teas' })) as Payload
    dispatch(
      keepLongerList
        ? hydrateKeepingLongerLists(api, payload)
        : hydrate(api, payload),
    )
  }

  return (
    <>
      <button onClick={() => refresh(false)}>Refresh with defaults</button>
      <button onClick={() => refresh(true)}>Refresh and keep the list</button>
      <button disabled={!hasNextPage} onClick={() => fetchNextPage()}>
        Load more
      </button>
      <button
        onClick={async () => {
          const payload = (await startReviews({ data: 'teas-1' })) as Payload
          dispatch(hydrate(api, payload))
          setShowReviews(true)
        }}
      >
        Reviews from a server function
      </button>
      {showReviews && (
        <ErrorBoundary fallback={<p role="alert">Could not load reviews</p>}>
          <Suspense fallback={<p>Loading reviews</p>}>
            <Reviews />
          </Suspense>
        </ErrorBoundary>
      )}
      <ul>
        {data.pages.flatMap((page) =>
          page.items.map((product) => (
            <li key={product.id} data-testid="product">
              {`${product.name}: ${product.stock} in stock`}
            </li>
          )),
        )}
      </ul>
    </>
  )
}

function Reviews() {
  const { data } = api.useSuspenseGetReviewsQuery('teas-1')
  return data.map((review) => (
    <p key={review.id} data-testid="review">
      {review.text}
    </p>
  ))
}
