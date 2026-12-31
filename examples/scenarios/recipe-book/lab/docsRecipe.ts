import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import { dehydrate, hydrate } from '@reduxjs/toolkit/query'
import { api } from '../src/api'
import type { AppStore } from '../src/store'

// Change this when the shape of any cached data changes
const STORAGE_KEY = 'recipe-book-cache-v2'
const MAX_AGE_MS = 24 * 60 * 60 * 1000

export function restoreCache(store: AppStore) {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return
    const payload: DehydratedStateFromApi<typeof api> = JSON.parse(saved)
    store.dispatch(
      hydrate(api, payload, {
        // Keep entries that no component has read yet for 10 minutes
        retainFor: 600,
        shouldHydrateQuery: (entry) =>
          entry.status === 'fulfilled' &&
          Date.now() - (entry.fulfilledTimeStamp ?? 0) < MAX_AGE_MS,
      }),
    )
  } catch {
    localStorage.removeItem(STORAGE_KEY)
  }
}

export function saveCacheOnChange(store: AppStore) {
  let timer: ReturnType<typeof setTimeout> | undefined

  return store.subscribe(() => {
    // Save at most once per second
    timer ??= setTimeout(() => {
      timer = undefined
      const payload = store.dispatch(
        dehydrate(api, {
          shouldDehydrateQuery: (entry) => entry.status === 'fulfilled',
        }),
      )
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
      } catch {
        // Storage is full or not available
      }
    }, 1000)
  })
}
