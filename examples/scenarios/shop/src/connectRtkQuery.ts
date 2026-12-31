import type { AnyRouter } from '@tanstack/react-router'
import {
  dehydrate,
  hydrate,
  type DehydratedStateFromApi,
} from '@reduxjs/toolkit/query'
import type { api as shopApi } from './store/api'
import type { AppStore } from './store/store'

type Payload = DehydratedStateFromApi<typeof shopApi>

type RouterState = {
  rtkQuery: {
    initial: Payload
    /** Queries that started after `initial` was taken, while the page was still rendering. */
    late: ReadableStream<Payload>
  }
}

/**
 * Sends the RTK Query cache from the server's store to the browser's store.
 * Call it once, right after `createRouter`.
 */
export function connectRtkQuery(
  router: AnyRouter,
  store: AppStore,
  api: typeof shopApi,
) {
  router.options.dehydrate = (): RouterState => {
    const { serverSsr } = router
    if (!serverSsr) throw new Error('dehydrate must run during a server render')

    const sent = new Set<string>()
    const takeUnsent = () =>
      store.dispatch(
        dehydrate(api, {
          includePending: true,
          shouldDehydrateQuery: ({ queryCacheKey }) => {
            if (sent.has(queryCacheKey)) return false
            sent.add(queryCacheKey)
            return true
          },
        }),
      )

    const initial = takeUnsent()
    const late = new ReadableStream<Payload>({
      start(controller) {
        const sendLate = () => {
          const payload = takeUnsent()
          if (payload.queries.length > 0) controller.enqueue(payload)
        }
        const unsubscribe = store.subscribe(sendLate)
        serverSsr.onRenderFinished(() => {
          unsubscribe()
          sendLate()
          controller.close()
        })
        serverSsr.onCleanup(() => {
          unsubscribe()
          // Clears the timers that would keep this request's store in memory
          store.dispatch(api.util.resetApiState())
        })
      },
    })
    return { rtkQuery: { initial, late } }
  }

  router.options.hydrate = ({ rtkQuery }: RouterState) => {
    const hydratePayload = (payload: Payload) =>
      store.dispatch(hydrate(api, payload, { runLifecycles: true }))

    hydratePayload(rtkQuery.initial)
    void readAll(rtkQuery.late, hydratePayload)
  }
}

async function readAll<T>(stream: ReadableStream<T>, onValue: (v: T) => void) {
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    onValue(value)
  }
}
