const slice = createSlice({
  name: 'slice',
  initialState,

  reducers: (create) => ({
    create: create.reducer((state) => {
      state.create = true
    })
  })
})

// Left as they are, because their meaning would change inside the callback
const computedSlice = createSlice({
  name: 'computed',
  initialState,
  reducers: {
    [create]: (state) => state
  }
})

const helperSlice = createSlice({
  name: 'helper',
  initialState,
  reducers: {
    add: (state, action) => {
      state.items.push(create(action.payload))
    }
  }
})

async function setup() {
  return createSlice({
    name: 'awaited',
    initialState,
    reducers: {
      load: withReducer(await loadReducer())
    }
  })
}

async function setupMethod() {
  return createSlice({
    name: 'method',
    initialState,
    reducers: {
      [await loadType()](state) {
        return state
      }
    }
  })
}

const asyncSlice = createSlice({
  name: 'async',
  initialState,
  reducers: {
    async load(state) {
      await save(state)
    }
  }
})

const computedRoleSlice = createSlice({
  name: 'computedRole',
  initialState,
  reducers: {
    add: {
      reducer: (state) => state,
      [prepare]: (payload) => ({ payload })
    }
  }
})
