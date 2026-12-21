import { configureStore, createSlice } from '@reduxjs/toolkit'

export const store = configureStore({ reducer: createSlice({ name: 'a', initialState: 0, reducers: {} }).reducer })
