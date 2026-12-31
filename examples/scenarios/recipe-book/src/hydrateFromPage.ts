import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import { hydrate } from '@reduxjs/toolkit/query'
import { api } from './api'
import type { AppStore } from './store'

export function hydrateFromPage(store: AppStore) {
  const json = document.getElementById('rtk-query-data')?.textContent
  if (!json?.trim()) return
  const payload: DehydratedStateFromApi<typeof api> = JSON.parse(json)
  store.dispatch(hydrate(api, payload))
}
