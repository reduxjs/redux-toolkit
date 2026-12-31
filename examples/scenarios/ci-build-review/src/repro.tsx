import { useReadQuery } from '@reduxjs/toolkit/query/react'
import type { TypedQueryRef } from '@reduxjs/toolkit/query/react'
import { Suspense, useDeferredValue, useState, useTransition } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from 'react-error-boundary'
import { Provider } from 'react-redux'
import { BrowserRouter, useSearchParams } from 'react-router'
import { api } from './api.ts'
import { store } from './store.ts'
import type { BuildDetails } from './types.ts'

const Boundaries = ({ children }: { children: React.ReactNode }) => (
  <ErrorBoundary fallback={<p role="alert">Failed</p>}>
    <Suspense fallback={<p data-testid="fallback">Loading…</p>}>
      {children}
    </Suspense>
  </ErrorBoundary>
)

function ReadBuild({
  buildRef,
}: {
  buildRef: TypedQueryRef<BuildDetails, string>
}) {
  const { data } = useReadQuery(buildRef)
  return <h1>{data.id}</h1>
}

function SuspenseBuild({ id }: { id: string }) {
  const { data } = api.useSuspenseGetBuildQuery(id)
  return <h1>{data.id}</h1>
}

/** The structure from the Suspense docs: change the arg inside startTransition. */
function StartInTransition() {
  const [id, setId] = useState('b-1001')
  const [isPending, startTransition] = useTransition()
  const [buildRef] = api.endpoints.getBuild.useStartQuery(id)
  return (
    <>
      <button onClick={() => startTransition(() => setId('b-1002'))}>
        Next
      </button>
      <output>{isPending ? 'pending' : 'idle'}</output>
      <Boundaries>
        <ReadBuild buildRef={buildRef} />
      </Boundaries>
    </>
  )
}

/** The same transition, with the request started inside the boundary. */
function SuspenseQueryInTransition() {
  const [id, setId] = useState('b-1001')
  const [, startTransition] = useTransition()
  return (
    <>
      <button onClick={() => startTransition(() => setId('b-1002'))}>
        Next
      </button>
      <Boundaries>
        <SuspenseBuild id={id} />
      </Boundaries>
    </>
  )
}

/** An urgent update, with the ref deferred. */
function StartWithDeferredRef() {
  const [id, setId] = useState('b-1001')
  const [buildRef] = api.endpoints.getBuild.useStartQuery(id)
  return (
    <>
      <button onClick={() => setId('b-1002')}>Next</button>
      <Boundaries>
        <ReadBuild buildRef={useDeferredValue(buildRef)} />
      </Boundaries>
    </>
  )
}

/** The arg comes from the URL. React Router starts the transition. */
function StartFromRouter() {
  const [params, setParams] = useSearchParams()
  const [buildRef] = api.endpoints.getBuild.useStartQuery(
    params.get('id') ?? 'b-1001',
  )
  return (
    <>
      <button onClick={() => setParams({ case: 'router', id: 'b-1002' })}>
        Next
      </button>
      <Boundaries>
        <ReadBuild buildRef={buildRef} />
      </Boundaries>
    </>
  )
}

/** The ErrorBoundary example from the Suspense docs, used with a changing id. */
function DocsErrorBoundary() {
  const [id, setId] = useState('b-1001')
  const [buildRef] = api.endpoints.getBuild.useStartQuery(id)
  return (
    <>
      <button onClick={() => setId('b-1002')}>Next</button>
      <button onClick={() => setId('b-1004')}>Other</button>
      <Boundaries>
        <ReadBuild buildRef={buildRef} />
      </Boundaries>
    </>
  )
}

/** React Router's default transitions, with the ref deferred as well. */
function RouterDeferredRef() {
  const [params, setParams] = useSearchParams()
  const id = params.get('id') ?? 'b-1001'
  const [buildRef] = api.endpoints.getBuild.useStartQuery(id)
  return (
    <>
      <button
        onClick={() => setParams({ case: 'routerDeferredRef', id: 'b-1002' })}
      >
        Next
      </button>
      <output>{id}</output>
      <Boundaries>
        <ReadBuild buildRef={useDeferredValue(buildRef)} />
      </Boundaries>
    </>
  )
}

/** React Router's default transitions, with plain useQuery. */
function RouterUseQuery() {
  const [params, setParams] = useSearchParams()
  const id = params.get('id') ?? 'b-1001'
  const { data, isFetching } = api.useGetBuildQuery(id)
  return (
    <>
      <button
        onClick={() => setParams({ case: 'routerUseQuery', id: 'b-1002' })}
      >
        Next
      </button>
      <output>{id}</output>
      {data && (
        <h1 className={isFetching ? 'pending' : undefined}>{data.id}</h1>
      )}
    </>
  )
}

const cases: Record<string, React.ReactNode> = {
  docsErrorBoundary: <DocsErrorBoundary />,
  routerDeferredRef: <RouterDeferredRef />,
  routerUseQuery: <RouterUseQuery />,
  transition: <StartInTransition />,
  suspenseQuery: <SuspenseQueryInTransition />,
  deferredRef: <StartWithDeferredRef />,
  router: <StartFromRouter />,
}

createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <BrowserRouter>
      {cases[new URLSearchParams(location.search).get('case') ?? 'transition']}
    </BrowserRouter>
  </Provider>,
)
