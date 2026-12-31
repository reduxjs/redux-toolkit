import { useMemo, useState } from 'react'
import type { GetServerSideProps } from 'next'
import { Provider } from 'react-redux'
import {
  dehydrate,
  hydrate,
  type DehydratedStateFromApi,
} from '@reduxjs/toolkit/query'
import { experimentsApi, makeExperimentStore } from '../../experiments/api'

type Props = { payload: DehydratedStateFromApi<typeof experimentsApi> }

export const getServerSideProps: GetServerSideProps<Props> = async () => {
  const store = makeExperimentStore()
  await store.dispatch(experimentsApi.endpoints.log.initiate())
  const payload = store.dispatch(dehydrate(experimentsApi))
  return { props: { payload: JSON.parse(JSON.stringify(payload)) } }
}

function Log() {
  const { data, refetch, fetchNextPage } = experimentsApi.useLogInfiniteQuery()
  return (
    <>
      <pre id="params">{JSON.stringify(data?.pageParams)}</pre>
      <ul>
        {data?.pages.flatMap(({ lines }) =>
          lines.map((line) => <li key={line}>{line}</li>),
        )}
      </ul>
      <button onClick={() => refetch()}>Refetch</button>
      <button onClick={() => fetchNextPage()}>More</button>
    </>
  )
}

export default function LogPage({ payload }: Props) {
  const [store] = useState(makeExperimentStore)
  useMemo(
    () => store.dispatch(hydrate(experimentsApi, payload)),
    [store, payload],
  )
  return (
    <Provider store={store}>
      <Log />
    </Provider>
  )
}
