import type { GetServerSideProps } from 'next'
import { useRouter } from 'next/router'
import { dehydrateAll, type PageProps } from '../../../payloads'
import { accountsApi } from '../../../services/accountsApi'
import {
  stationsApi,
  useGetReadingQuery,
  useGetStationQuery,
} from '../../../services/stationsApi'
import { makeStore } from '../../../store'

const READING_WAIT_MS = 1500
const POLL_MS = 2000

export const getServerSideProps: GetServerSideProps<PageProps> = async ({
  params,
  req,
}) => {
  const id = String(params?.id)
  const store = makeStore({ cookie: req.headers.cookie })
  const reading = store.dispatch(stationsApi.endpoints.getReading.initiate(id))
  const [station] = await Promise.all([
    store.dispatch(stationsApi.endpoints.getStation.initiate(id)),
    store.dispatch(accountsApi.endpoints.getSession.initiate()),
    // A slow reading must not hold up the page. The browser asks for it instead.
    Promise.race([
      reading,
      new Promise((resolve) => setTimeout(resolve, READING_WAIT_MS)),
    ]),
  ])
  if (
    station.error &&
    'status' in station.error &&
    station.error.status === 404
  ) {
    return { notFound: true }
  }
  return { props: { payloads: dehydrateAll(store) } }
}

export default function LivePage() {
  const id = String(useRouter().query.id)
  const { data: station } = useGetStationQuery(id)
  const {
    data: reading,
    isError,
    refetch,
  } = useGetReadingQuery(id, { pollingInterval: POLL_MS })

  return (
    <>
      <h1>{station?.name ?? id}</h1>
      <div data-testid="reading">
        {reading ? (
          <p>
            {reading.temperature.toFixed(1)} °C (reading {reading.sequence})
          </p>
        ) : isError ? (
          <p>
            Reading unavailable{' '}
            <button onClick={() => refetch()}>Try again</button>
          </p>
        ) : (
          <p>Loading reading...</p>
        )}
      </div>
    </>
  )
}
