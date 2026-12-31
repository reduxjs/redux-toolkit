import type { GetStaticProps } from 'next'
import { dehydrate } from '@reduxjs/toolkit/query'
import {
  cases,
  experimentsApi,
  makeExperimentStore,
} from '../../experiments/api'

// `RAW_STATIC=1 next build` skips the JSON step, to see whether the build fails
export const getStaticProps: GetStaticProps = async () => {
  const store = makeExperimentStore()
  await cases['no-argument'](store)
  const payload = store.dispatch(dehydrate(experimentsApi))
  return {
    props: {
      payload: process.env.RAW_STATIC
        ? payload
        : JSON.parse(JSON.stringify(payload)),
    },
  }
}

export default function RawStaticPage({ payload }: { payload: unknown }) {
  return <pre id="payload">{JSON.stringify(payload, null, 2)}</pre>
}
