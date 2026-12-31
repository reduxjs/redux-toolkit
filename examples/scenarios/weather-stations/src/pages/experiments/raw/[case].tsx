import type { GetServerSideProps } from 'next'
import { dehydrate } from '@reduxjs/toolkit/query'
import {
  cases,
  experimentsApi,
  makeExperimentStore,
} from '../../../experiments/api'

// Returns the payload without the JSON step, to see what Next rejects.
// `?omit` leaves out `originalArgs` when it is undefined, as `dehydrate` could.
export const getServerSideProps: GetServerSideProps = async ({
  params,
  query,
}) => {
  const run = cases[String(params?.case)]
  if (!run) return { notFound: true }
  const store = makeExperimentStore()
  await run(store)
  const payload = store.dispatch(dehydrate(experimentsApi))
  if (!('omit' in query)) return { props: { payload } }
  const queries = payload.queries.map(({ originalArgs, ...entry }) =>
    originalArgs === undefined ? entry : { ...entry, originalArgs },
  )
  return { props: { payload: { ...payload, queries } } }
}

export default function RawPayloadPage({ payload }: { payload: unknown }) {
  return <pre id="payload">{JSON.stringify(payload, null, 2)}</pre>
}
