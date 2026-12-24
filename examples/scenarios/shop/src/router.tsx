import { createRouter } from '@tanstack/react-router'
import { Provider } from 'react-redux'
import { connectRtkQuery } from './connectRtkQuery'
import { connectRtkQueryLikeTheDocs } from './connectRtkQueryLikeTheDocs'
import { routeTree } from './routeTree.gen'
import { api } from './store/api'
import { makeStore } from './store/store'

export function getRouter() {
  const store = makeStore()

  const router = createRouter({
    routeTree,
    context: { store },
    scrollRestoration: true,
    defaultPreload: 'intent',
    // RTK Query decides what is cached, so the router should always run loaders
    defaultPreloadStaleTime: 0,
    Wrap: ({ children }) => <Provider store={store}>{children}</Provider>,
  })

  const connect =
    import.meta.env.MODE === 'docs'
      ? connectRtkQueryLikeTheDocs
      : connectRtkQuery
  connect(router, store, api)
  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
