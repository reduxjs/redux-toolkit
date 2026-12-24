import { configureStore, createSlice } from '@reduxjs/toolkit'
import type { PayloadAction } from '@reduxjs/toolkit'
import { useDispatch, useSelector } from 'react-redux'
import { api } from './api'
import type { Environment } from './types'

const uiSlice = createSlice({
  name: 'ui',
  initialState: { environment: 'production' as Environment },
  reducers: {
    environmentChanged(state, action: PayloadAction<Environment>) {
      state.environment = action.payload
    },
  },
  selectors: {
    selectEnvironment: (state) => state.environment,
  },
})

export const { environmentChanged } = uiSlice.actions
export const { selectEnvironment } = uiSlice.selectors

export const store = configureStore({
  reducer: { ui: uiSlice.reducer, [api.reducerPath]: api.reducer },
  middleware: (getDefault) => getDefault().concat(api.middleware),
})

export const useAppDispatch = useDispatch.withTypes<typeof store.dispatch>()
export const useAppSelector =
  useSelector.withTypes<ReturnType<typeof store.getState>>()
