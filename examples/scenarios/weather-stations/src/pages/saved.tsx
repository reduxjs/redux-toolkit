import type { GetServerSideProps } from 'next'
import { dehydrateAll, type PageProps } from '../payloads'
import { accountsApi, useGetSavedQuery } from '../services/accountsApi'
import { stationsApi, useGetStationsQuery } from '../services/stationsApi'
import { makeStore } from '../store'

export const getServerSideProps: GetServerSideProps<PageProps> = async ({
  req,
  res,
}) => {
  // Next's default for these pages already forbids shared caches. This states it.
  res.setHeader('Cache-Control', 'private, no-store')

  const store = makeStore({ cookie: req.headers.cookie })
  const { data: user } = await store.dispatch(
    accountsApi.endpoints.getSession.initiate(),
  )
  if (!user) return { redirect: { destination: '/sign-in', permanent: false } }

  await Promise.all([
    store.dispatch(accountsApi.endpoints.getSaved.initiate()),
    store.dispatch(stationsApi.endpoints.getStations.initiate()),
  ])
  return { props: { payloads: dehydrateAll(store) } }
}

export default function SavedPage() {
  const { data: saved, isLoading } = useGetSavedQuery()
  const { data: stations } = useGetStationsQuery()

  if (isLoading) return <p>Loading saved stations...</p>
  if (!saved) return <p>Saved stations unavailable</p>

  return (
    <>
      <h1>Saved stations</h1>
      <ul>
        {saved.map(({ stationId, note }) => (
          <li key={stationId}>
            {stations?.find(({ id }) => id === stationId)?.name ?? stationId}:{' '}
            {note}
          </li>
        ))}
      </ul>
    </>
  )
}
