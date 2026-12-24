import type { GetServerSideProps } from 'next'
import Link from 'next/link'
import { dehydrateAll, type PageProps } from '../payloads'
import {
  accountsApi,
  useGetSavedQuery,
  useGetSessionQuery,
  useSaveStationMutation,
} from '../services/accountsApi'
import { stationsApi, useGetStationsQuery } from '../services/stationsApi'
import { makeStore } from '../store'

export const getServerSideProps: GetServerSideProps<PageProps> = async ({
  req,
}) => {
  const store = makeStore({ cookie: req.headers.cookie })
  const stations = store.dispatch(stationsApi.endpoints.getStations.initiate())
  const { data: user } = await store.dispatch(
    accountsApi.endpoints.getSession.initiate(),
  )
  if (user) await store.dispatch(accountsApi.endpoints.getSaved.initiate())
  await stations
  return { props: { payloads: dehydrateAll(store) } }
}

export default function StationListPage() {
  const { data: stations, isLoading } = useGetStationsQuery()
  const { data: user } = useGetSessionQuery()
  const { data: saved } = useGetSavedQuery(undefined, { skip: !user })
  const [saveStation] = useSaveStationMutation()

  if (isLoading) return <p>Loading stations...</p>
  if (!stations) return <p>Stations unavailable</p>

  return (
    <>
      <h1>Weather stations</h1>
      <ul>
        {stations.map(({ id, name }) => (
          <li key={id}>
            <Link href={`/stations/${id}`}>{name}</Link>{' '}
            <Link href={`/stations/${id}/live`}>Live</Link>{' '}
            {saved &&
              (saved.some((item) => item.stationId === id) ? (
                <span>Saved</span>
              ) : (
                <button onClick={() => saveStation(id)}>Save {name}</button>
              ))}
          </li>
        ))}
      </ul>
    </>
  )
}
