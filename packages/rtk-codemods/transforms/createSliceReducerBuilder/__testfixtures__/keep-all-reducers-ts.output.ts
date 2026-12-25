import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit'
import { createSlice } from '@reduxjs/toolkit'

const computedSlice = createSlice({
  name: 'computed',
  initialState,

  reducers: (create) => ({
    [ADD_TODO]: create.reducer((state, action: PayloadAction<string>) => {
      state.push(action.payload)
    }),

    [`${prefix}Removed`]: create.reducer((state) => {
      state.pop()
    })
  })
})

// The slices below are left as they are, because they have a reducer that can
// not be converted

const spreadSlice = createSlice({
  name: 'spread',
  initialState,
  reducers: {
    ...sharedReducers,
    reset: () => initialState
  }
})

const castSlice = createSlice({
  name: 'cast',
  initialState,
  reducers: {
    add: addItem as CaseReducer<State, PayloadAction<Item>>,
    reset: () => initialState
  }
})

const preparedSlice = createSlice({
  name: 'prepared',
  initialState,
  reducers: {
    add: {
      reducer: addItem,
      prepare: prepareItem as PrepareAction<Item>
    },
    reset: () => initialState
  }
})
