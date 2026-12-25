createReducer(initialState, (builder) => {
  builder.addCase("builder", (state) => {
    state.builder = true
  });
})

// Left as they are, because their meaning would change inside the callback
createReducer(initialState, {
  [loaded.type]: builder()
})

async function setup() {
  return createReducer(initialState, {
    [loaded.type]: await loadReducer()
  })
}

function* setupSaga() {
  return createReducer(initialState, {
    [loaded.type]: yield loadReducer
  })
}
