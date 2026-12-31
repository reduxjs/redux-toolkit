const slice = createSlice({
  name: 'slice',
  initialState,
  extraReducers: {
    builder: (state) => {
      state.builder = true
    },
    42: reducer,
    [43]: reducer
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

async function setupMethod() {
  return createSlice({
    name: 'method',
    initialState,
    extraReducers: {
      [await loadType()](state) {
        return state
      }
    }
  })
}

const asyncSlice = createSlice({
  name: 'async',
  initialState,
  extraReducers: {
    async [loaded.type](state) {
      await save(state)
    }
  }
})
