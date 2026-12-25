createReducer(initialState, (builder) => {
  builder.addCase("builder", (state) => {
    state.builder = true
  });

  builder.addCase("42", reducer);
  builder.addCase("43", reducer);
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

async function setupMethod() {
  return createReducer(initialState, {
    [await loadType()](state) {
      return state
    }
  })
}

createReducer(initialState, {
  async [loaded.type](state) {
    await save(state)
  }
})
