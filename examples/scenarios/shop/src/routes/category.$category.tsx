import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { api } from '../store/api'
import { hasStatus } from '../store/hasStatus'

export const Route = createFileRoute('/category/$category')({
  loader: async ({ context, params }) => {
    const { error } = await context.store.dispatch(
      api.endpoints.getProducts.initiate(params.category, { subscribe: false }),
    )
    if (hasStatus(error, 404)) throw notFound()
    if (error) throw new Error('Could not load the products')
  },
  component: CategoryPage,
  notFoundComponent: () => <p>Category not found</p>,
})

function CategoryPage() {
  const { category } = Route.useParams()
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } =
    api.useSuspenseGetProductsInfiniteQuery(category)

  return (
    <>
      <h1>{category}</h1>
      <ul>
        {data.pages.flatMap((page) =>
          page.items.map((product) => (
            <li
              key={product.id}
              data-testid="product"
              style={{ height: 120, borderTop: '1px solid #ccc' }}
            >
              <Link to="/product/$productId" params={{ productId: product.id }}>
                {product.name}
              </Link>
            </li>
          )),
        )}
      </ul>
      {hasNextPage && (
        <button disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
          Load more
        </button>
      )}
    </>
  )
}
