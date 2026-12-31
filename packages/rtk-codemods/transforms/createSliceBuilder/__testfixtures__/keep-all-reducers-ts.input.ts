import { createSlice } from '@reduxjs/toolkit'

const userSlice = createSlice({
  name: 'user',
  initialState,
  extraReducers: {
    [fetchUser.fulfilled]: withLoading((state, action) => {
      state.user = action.payload
    }),
    [fetchUser.rejected]: handleError as CaseReducer<UserState>,
    [logout]: () => initialState
  }
})

// Left as it is, because a spread has no `addCase` equivalent
const accountSlice = createSlice({
  name: 'account',
  initialState,
  extraReducers: {
    ...sharedReducers,
    [logout]: () => initialState
  }
})
