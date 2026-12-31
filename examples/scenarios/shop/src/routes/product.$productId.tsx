import { Suspense } from 'react'
import {
  Link,
  createFileRoute,
  notFound,
  useRouter,
} from '@tanstack/react-router'
import { useReadQuery } from '@reduxjs/toolkit/query/react'
import type { TypedQueryRef } from '@reduxjs/toolkit/query/react'
import { ErrorBoundary } from 'react-error-boundary'
import { api, type Review } from '../store/api'
import { hasStatus } from '../store/hasStatus'
import { useAppDispatch } from '../store/store'

export const Route = createFileRoute('/product/$productId')({
  loader: async ({ context, params: { productId } }) => {
    const { dispatch } = context.store
    // Slow: start it and pass the ref to the component that reads it
    const reviewsRef = dispatch(api.endpoints.getReviews.startQuery(productId))
    // Needed for the first HTML: wait
    const { error } = await dispatch(
      api.endpoints.getProduct.initiate(productId, { subscribe: false }),
    )
    if (hasStatus(error, 404)) throw notFound()
    if (error) throw new Error('Could not load this product')
    return { reviewsRef }
  },
  component: ProductPage,
  notFoundComponent: () => <p>Product not found</p>,
  errorComponent: ProductError,
})

function ProductPage() {
  const { productId } = Route.useParams()
  const { reviewsRef } = Route.useLoaderData()
  const dispatch = useAppDispatch()
  const { data: product } = api.useSuspenseGetProductQuery(productId)
  const [addToCart, { isLoading, isError }] = api.useAddToCartMutation()

  return (
    <>
      <h1>{product.name}</h1>
      <p>
        <Link
          to="/category/$category"
          params={{ category: product.category }}
          preload={false}
        >
          {`All ${product.category}`}
        </Link>
      </p>
      <p data-testid="price">{`$${product.price}`}</p>
      <p data-testid="stock">{`${product.stock} in stock`}</p>
      <button disabled={isLoading} onClick={() => addToCart(productId)}>
        Add to cart
      </button>
      {isError && <p role="alert">Could not add this to your cart</p>}

      <h2>Reviews</h2>
      <ErrorBoundary
        resetKeys={[productId]}
        onReset={() =>
          dispatch(api.util.resetQueryError('getReviews', productId))
        }
        fallbackRender={({ resetErrorBoundary }) => (
          <p role="alert">
            Could not load reviews{' '}
            <button onClick={resetErrorBoundary}>Retry reviews</button>
          </p>
        )}
      >
        <Suspense fallback={<p>Loading reviews</p>}>
          <Reviews reviewsRef={reviewsRef} />
        </Suspense>
      </ErrorBoundary>

      <h2>Related</h2>
      <Suspense fallback={<p>Loading related</p>}>
        <Related productId={productId} />
      </Suspense>
    </>
  )
}

function Reviews({
  reviewsRef,
}: {
  reviewsRef: TypedQueryRef<Review[], string>
}) {
  const { data: reviews } = useReadQuery(reviewsRef)
  return (
    <ul>
      {reviews.map((review) => (
        <li key={review.id} data-testid="review">
          {`${review.author}: ${review.text}`}
        </li>
      ))}
    </ul>
  )
}

function Related({ productId }: { productId: string }) {
  const { data: related } = api.useSuspenseGetRelatedQuery(productId)
  return (
    <ul>
      {related.map((product) => (
        <li key={product.id} data-testid="related">
          <Link to="/product/$productId" params={{ productId: product.id }}>
            {product.name}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function ProductError() {
  const router = useRouter()
  return (
    <p role="alert">
      Could not load this product{' '}
      <button onClick={() => router.invalidate()}>Retry product</button>
    </p>
  )
}
