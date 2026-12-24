import { createReducer } from '@reduxjs/toolkit'

createReducer(initialState, {
  [loaded.type]: withLoading((state, action) => {
    state.user = action.payload
  }),
  [updated.type]: isAdmin ? updateAll : updateOwn,
  [reset.type]: () => initialState
})

// Left as it is, because a spread has no `addCase` equivalent
createReducer(initialState, {
  ...sharedReducers,
  [reset.type]: () => initialState
})
