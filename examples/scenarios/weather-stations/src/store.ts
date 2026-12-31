import { configureStore } from '@reduxjs/toolkit'
import { accountsApi, type RequestContext } from './services/accountsApi'
import { stationsApi } from './services/stationsApi'

export const makeStore = (context: RequestContext = {}) =>
  configureStore({
    reducer: {
      [stationsApi.reducerPath]: stationsApi.reducer,
      [accountsApi.reducerPath]: accountsApi.reducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ thunk: { extraArgument: context } }).concat(
        stationsApi.middleware,
        accountsApi.middleware,
      ),
  })

export type AppStore = ReturnType<typeof makeStore>
