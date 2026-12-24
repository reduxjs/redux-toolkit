import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { createIsomorphicFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'

export const API_URL = 'http://localhost:4341'

export type Product = {
  id: string
  category: string
  name: string
  price: number
  stock: number
}
export type ProductPage = { items: Product[]; nextPage: number | null }
export type Review = { id: number; author: string; text: string }
export type Cart = {
  owner: string
  items: { productId: string; quantity: number }[]
}

// The browser sends its own cookies. On the server they come from the page request.
const getCookieToForward = createIsomorphicFn()
  .client((): string | undefined => undefined)
  .server(() => getRequestHeader('cookie'))

export const api = createApi({
  baseQuery: fetchBaseQuery({
    baseUrl: API_URL,
    credentials: 'include',
    prepareHeaders: (headers) => {
      const cookie = getCookieToForward()
      if (cookie) headers.set('cookie', cookie)
    },
  }),
  tagTypes: ['Cart'],
  endpoints: (build) => ({
    getProducts: build.infiniteQuery<ProductPage, string, number>({
      query: ({ queryArg, pageParam }) => ({
        url: '/products',
        params: { category: queryArg, page: pageParam },
      }),
      infiniteQueryOptions: {
        initialPageParam: 1,
        getNextPageParam: (lastPage) => lastPage.nextPage,
      },
    }),
    getProduct: build.query<Product, string>({
      query: (id) => `/products/${id}`,
      async onCacheEntryAdded(
        id,
        { cacheDataLoaded, cacheEntryRemoved, updateCachedData },
      ) {
        // The server creates a cache entry too, but must not open a stream
        if (typeof window === 'undefined') return
        try {
          await cacheDataLoaded
        } catch {
          return
        }
        const stream = new EventSource(
          `${API_URL}/products/${id}/stock-stream`,
          { withCredentials: true },
        )
        stream.onmessage = (event) => {
          const { stock } = JSON.parse(event.data) as { stock: number }
          updateCachedData((draft) => {
            draft.stock = stock
          })
        }
        await cacheEntryRemoved
        stream.close()
      },
    }),
    getReviews: build.query<Review[], string>({
      query: (id) => `/products/${id}/reviews`,
    }),
    getRelated: build.query<Product[], string>({
      query: (id) => `/products/${id}/related`,
    }),
    getCart: build.query<Cart, void>({
      query: () => '/cart',
      providesTags: ['Cart'],
    }),
    addToCart: build.mutation<Cart, string>({
      query: (productId) => ({
        url: '/cart/items',
        method: 'POST',
        body: { productId },
      }),
      invalidatesTags: ['Cart'],
      async onQueryStarted(productId, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          api.util.updateQueryData('getCart', undefined, (draft) => {
            const item = draft.items.find((i) => i.productId === productId)
            if (item) item.quantity++
            else draft.items.push({ productId, quantity: 1 })
          }),
        )
        queryFulfilled.catch(patch.undo)
      },
    }),
  }),
})
