import type { DehydratedStateFromApi } from '@reduxjs/toolkit/query'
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
    stations: store.dispatch(stationsApi.util.dehydrate()),
    accounts: store.dispatch(accountsApi.util.dehydrate()),
  }
  // Next rejects `undefined` in props
  return JSON.parse(JSON.stringify(payloads))
}

export function hydrateAll(store: AppStore, payloads: Payloads) {
  store.dispatch(stationsApi.util.hydrate(payloads.stations))
  store.dispatch(accountsApi.util.hydrate(payloads.accounts))
}
