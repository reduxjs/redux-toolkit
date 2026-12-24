import type { GetStaticProps } from 'next'
import {
  cases,
  experimentsApi,
  makeExperimentStore,
} from '../../experiments/api'

// `RAW_STATIC=1 next build` skips the JSON step, to see whether the build fails
export const getStaticProps: GetStaticProps = async () => {
  const store = makeExperimentStore()
  await cases['no-argument'](store)
  const payload = store.dispatch(experimentsApi.util.dehydrate())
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
