import { configureStore } from '@reduxjs/toolkit'
import { useDispatch } from 'react-redux'
import { api } from './api'

export const makeStore = () =>
  configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(api.middleware),
    // Without `requestAnimationFrame`, the default batching tells subscribers about query results
    // after a 10 ms timer. On the server that is late enough for React to send the HTML of a fast
    // query before `connectRtkQuery` sends its data, and the browser may then request it again.
    enhancers: (getDefaultEnhancers) =>
      getDefaultEnhancers(
        typeof window === 'undefined' ? { autoBatch: { type: 'tick' } } : {},
      ),
  })

export type AppStore = ReturnType<typeof makeStore>
export type AppDispatch = AppStore['dispatch']
export const useAppDispatch = useDispatch.withTypes<AppDispatch>()
