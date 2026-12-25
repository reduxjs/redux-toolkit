const slice = createSlice({
  name: 'slice',
  initialState,

  extraReducers: (builder) => {
    builder.addCase("builder", (state) => {
      state.builder = true
    });
  }
})

// Left as they are, because their meaning would change inside the callback
const shadowedSlice = createSlice({
  name: 'shadowed',
  initialState,
  extraReducers: {
    [loaded.type]: builder()
  }
})

async function setup() {
  return createSlice({
    name: 'awaited',
    initialState,
    extraReducers: {
      [loaded.type]: await loadReducer()
    }
  })
}
