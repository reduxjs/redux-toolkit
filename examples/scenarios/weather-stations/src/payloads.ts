import {
  dehydrate,
  hydrate,
  type DehydratedStateFromApi,
} from '@reduxjs/toolkit/query'
import { accountsApi } from './services/accountsApi'
import { stationsApi } from './services/stationsApi'
import type { AppStore } from './store'

export type Payloads = {
  stations: DehydratedStateFromApi<typeof stationsApi>
  accounts: DehydratedStateFromApi<typeof accountsApi>
}

export type PageProps = { payloads?: Payloads }

export function dehydrateAll(store: AppStore): Payloads {
  const payloads: Payloads = {
    stations: store.dispatch(dehydrate(stationsApi)),
    accounts: store.dispatch(dehydrate(accountsApi)),
  }
  // Next rejects `undefined` in props
  return JSON.parse(JSON.stringify(payloads))
}

export function hydrateAll(store: AppStore, payloads: Payloads) {
  store.dispatch(hydrate(stationsApi, payloads.stations))
  store.dispatch(hydrate(accountsApi, payloads.accounts))
}
