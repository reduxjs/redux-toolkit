import type { AnyRouter } from '@tanstack/react-router'
import {
  dehydrate,
  hydrate,
  type DehydratedStateFromApi,
} from '@reduxjs/toolkit/query'
import type { api as shopApi } from './store/api'
import type { AppStore } from './store/store'

/** The setup from the RTK Query hydration docs, used by `pnpm build:docs`. */
export function connectRtkQueryLikeTheDocs(
  router: AnyRouter,
  store: AppStore,
  api: typeof shopApi,
) {
  router.options.dehydrate = () => {
    const payload: object = store.dispatch(
      dehydrate(api, { includePending: true }),
    )
    return { rtkQuery: payload }
  }
  router.options.hydrate = ({ rtkQuery }: { rtkQuery: object }) => {
    const payload = rtkQuery as DehydratedStateFromApi<typeof shopApi>
    store.dispatch(hydrate(api, payload))
  }
}
