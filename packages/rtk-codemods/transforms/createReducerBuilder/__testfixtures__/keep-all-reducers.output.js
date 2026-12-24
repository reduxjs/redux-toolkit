import { createReducer } from '@reduxjs/toolkit'

createReducer(initialState, (builder) => {
  builder.addCase(loaded.type, withLoading((state, action) => {
    state.user = action.payload
  }));

  builder.addCase(updated.type, isAdmin ? updateAll : updateOwn);
  builder.addCase(reset.type, () => initialState);
})

// Left as it is, because a spread has no `addCase` equivalent
createReducer(initialState, {
  ...sharedReducers,
  [reset.type]: () => initialState
})
