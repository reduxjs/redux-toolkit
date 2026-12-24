import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import { QueryStatus } from '@reduxjs/toolkit/query'
import type { api as shopApi } from './api'

type ShopApi = typeof shopApi

/** The recipe from the hydration docs, with `getProducts` in place of `getFeed`. */
export const hydrateKeepingLongerLists = (
  api: ShopApi,
  payload: DehydratedStateFromApi<ShopApi>,
) =>
  api.util.hydrate(payload, {
    shouldReplaceEntry(incoming, existing) {
      const incomingTime =
        (incoming.status === 'fulfilled'
          ? incoming.fulfilledTimeStamp
          : undefined) ??
        incoming.startedTimeStamp ??
        Date.now()
      const existingTime =
        existing.status === QueryStatus.fulfilled
          ? existing.fulfilledTimeStamp
          : existing.startedTimeStamp
      if (incomingTime <= existingTime) return false

      if (
        incoming.endpointName === 'getProducts' &&
        incoming.status === 'fulfilled'
      ) {
        // `existing` is not typed by endpoint
        const existingData = existing.data as typeof incoming.data | undefined
        return incoming.data.pages.length >= (existingData?.pages.length ?? 0)
      }
      return true
    },
  })
