import { configureStore, createSlice } from '@reduxjs/toolkit'
import type { TypedQueryRef } from '@reduxjs/toolkit/query/react'
import {
  createApi,
  fakeBaseQuery,
  useReadQuery,
} from '@reduxjs/toolkit/query/react'
import type { ReactNode } from 'react'
import { startTransition, Suspense, useDeferredValue, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from 'react-error-boundary'
import { Provider, useDispatch, useSelector } from 'react-redux'

// Open repro.html?case=<name>&fail=<n>. Item "b" fails its first <n> requests.
const params = new URLSearchParams(location.search)
let failuresLeft = Number(params.get('fail') ?? 0)

declare global {
  interface Window {
    calls: string[]
  }
}
window.calls = []

const api = createApi({
  baseQuery: fakeBaseQuery<{ message: string }>(),
  endpoints: (build) => ({
    getItem: build.query<string, string>({
      async queryFn(id) {
        window.calls.push(id)
        await new Promise((resolve) => setTimeout(resolve, 200))
        return id === 'b' && failuresLeft-- > 0
          ? { error: { message: `failed ${id}` } }
          : { data: `data ${id}` }
      },
    }),
  }),
})

const selection = createSlice({
  name: 'selection',
  initialState: 'a',
  reducers: {
    selected: (_state, action: { payload: string }) => action.payload,
  },
})

const store = configureStore({
  reducer: { [api.reducerPath]: api.reducer, selection: selection.reducer },
  middleware: (getDefault) => getDefault().concat(api.middleware),
})
type RootState = ReturnType<typeof store.getState>

function Boundary({
  id,
  resetKey = id,
  children,
}: {
  id: string
  resetKey?: string
  children: ReactNode
}) {
  return (
    <ErrorBoundary
      resetKeys={[resetKey]}
      onReset={() => store.dispatch(api.util.resetQueryError('getItem', id))}
      fallbackRender={({ resetErrorBoundary }) => (
        <p data-testid="error">
          Failed <button onClick={resetErrorBoundary}>Retry</button>
        </p>
      )}
    >
      <Suspense fallback={<p data-testid="fallback">Loading</p>}>
        {children}
      </Suspense>
    </ErrorBoundary>
  )
}

function ReadRef({ itemRef }: { itemRef: TypedQueryRef<string, string> }) {
  return <p data-testid="content">{useReadQuery(itemRef).data}</p>
}
function ReadId({ id }: { id: string }) {
  const { data } = api.endpoints.getItem.useSuspenseQuery(id)
  return <p data-testid="content">{data}</p>
}
/** What the cache holds, shown so it can be compared with the screen. */
function CacheStatus() {
  const status = useSelector(
    (state: RootState) => api.endpoints.getItem.select('b')(state).status,
  )
  return <p data-testid="cache">{status}</p>
}

function useTransitionId() {
  const [id, setId] = useState('a')
  return [id, () => startTransition(() => setId('b'))] as const
}

const cases: Record<string, () => ReactNode> = {
  /** The docs' useStartQuery example with `id` changed in a transition. */
  startQueryTransition() {
    const [id, next] = useTransitionId()
    const [itemRef] = api.endpoints.getItem.useStartQuery(id)
    return (
      <>
        <button onClick={next}>Next</button>
        <Boundary id={id}>
          <ReadRef itemRef={itemRef} />
        </Boundary>
      </>
    )
  },
  /** The same screen, deferring the ref in place of the argument. */
  startQueryDeferredRef() {
    const [id, setId] = useState('a')
    const [currentRef] = api.endpoints.getItem.useStartQuery(id)
    const itemRef = useDeferredValue(currentRef)
    return (
      <>
        <button onClick={() => setId('b')}>Next</button>
        <Boundary id={id} resetKey={useDeferredValue(id)}>
          <ReadRef itemRef={itemRef} />
        </Boundary>
      </>
    )
  },
  suspenseQueryTransition() {
    const [id, next] = useTransitionId()
    return (
      <>
        <button onClick={next}>Next</button>
        <Boundary id={id}>
          <ReadId id={id} />
        </Boundary>
      </>
    )
  },
  /** The docs' transition advice when the argument lives in Redux. */
  suspenseQueryReduxTransition() {
    const id = useSelector((state: RootState) => state.selection)
    const dispatch = useDispatch()
    return (
      <>
        <button
          onClick={() =>
            startTransition(() => {
              dispatch(selection.actions.selected('b'))
            })
          }
        >
          Next
        </button>
        <Boundary id={id}>
          <ReadId id={id} />
        </Boundary>
      </>
    )
  },
  /** `resetKeys` uses the current id while the children use the deferred id. */
  urgentResetKey() {
    const [id, setId] = useState('b')
    const deferredId = useDeferredValue(id)
    return (
      <>
        <button onClick={() => setId('a')}>Next</button>
        <Boundary id={deferredId} resetKey={id}>
          <ReadId id={deferredId} />
        </Boundary>
      </>
    )
  },
}

const Case = cases[params.get('case') ?? 'startQueryTransition']

createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <Case />
    <CacheStatus />
  </Provider>,
)
