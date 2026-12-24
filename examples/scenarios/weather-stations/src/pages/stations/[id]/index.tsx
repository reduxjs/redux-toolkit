import type { GetStaticPaths, GetStaticProps } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { dehydrateAll, type PageProps } from '../../../payloads'
import {
  stationsApi,
  useGetStationQuery,
} from '../../../services/stationsApi'
import { makeStore } from '../../../store'

export const getStaticPaths: GetStaticPaths = async () => {
  const store = makeStore()
  const stations = await store
    .dispatch(stationsApi.endpoints.getStations.initiate())
    .unwrap()
  return {
    paths: stations.map(({ id }) => ({ params: { id } })),
    fallback: 'blocking',
  }
}

export const getStaticProps: GetStaticProps<PageProps> = async ({ params }) => {
  const store = makeStore()
  const result = await store.dispatch(
    stationsApi.endpoints.getStation.initiate(String(params?.id)),
  )
  if (result.error) {
    if ('status' in result.error && result.error.status === 404) {
      return { notFound: true, revalidate: 60 }
    }
    // Throwing makes Next keep the last good page instead of storing a failed one
    throw new Error('Could not load the station')
  }
  return { props: { payloads: dehydrateAll(store) }, revalidate: 3600 }
}

export default function StationPage() {
  const id = String(useRouter().query.id)
  const {
    data: station,
    isLoading,
    refetch,
  } = useGetStationQuery(id, { refetchOnMountOrArgChange: 60 })

  if (isLoading) return <p>Loading station...</p>
  if (!station) return <p>Station unavailable</p>

  return (
    <>
      <h1>{station.name}</h1>
      <p>Elevation: {station.elevation} m</p>
      <p data-testid="notice">{station.notice}</p>
      <button onClick={() => refetch()}>Check again</button>{' '}
      <Link href={`/stations/${id}/live`}>Live readings</Link>
    </>
  )
}
