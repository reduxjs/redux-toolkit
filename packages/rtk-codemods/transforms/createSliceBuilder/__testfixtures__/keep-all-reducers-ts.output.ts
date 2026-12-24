import { createSlice } from '@reduxjs/toolkit'

const userSlice = createSlice({
  name: 'user',
  initialState,

  extraReducers: (builder) => {
    builder.addCase(fetchUser.fulfilled, withLoading((state, action) => {
      state.user = action.payload
    }));

    builder.addCase(fetchUser.rejected, handleError as CaseReducer<UserState>);
    builder.addCase(logout, () => initialState);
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
