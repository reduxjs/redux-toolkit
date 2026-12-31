import { createServerFn } from '@tanstack/react-start'
import { dehydrate } from '@reduxjs/toolkit/query'
import { api } from './store/api'
import { makeStore } from './store/store'

// `object` hides the payload's `unknown` errors from TanStack's serialization check

export const fetchFirstPage = createServerFn({ method: 'GET' })
  .validator((category: string) => category)
  .handler(async ({ data: category }): Promise<object> => {
    const { dispatch } = makeStore()
    await dispatch(
      api.endpoints.getProducts.initiate(category, { subscribe: false }),
    )
    return dispatch(dehydrate(api))
  })

export const startReviews = createServerFn({ method: 'GET' })
  .validator((productId: string) => productId)
  .handler(async ({ data: productId }): Promise<object> => {
    const { dispatch } = makeStore()
    dispatch(api.endpoints.getReviews.startQuery(productId))
    return dispatch(dehydrate(api, { includePending: true }))
  })
