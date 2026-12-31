import type { GetStaticProps } from 'next'
import { dehydrateAll, type PageProps } from '../../payloads'
import { stationsApi, useGetStationQuery } from '../../services/stationsApi'
import { makeStore } from '../../store'

// The documented Pages Router example moved to `getStaticProps` unchanged:
// no check for a failed request, and no age limit on the hook
export const getStaticProps: GetStaticProps<PageProps> = async () => {
  const store = makeStore()
  await store.dispatch(stationsApi.endpoints.getStation.initiate('alder-point'))
  return { props: { payloads: dehydrateAll(store) }, revalidate: 3600 }
}

export default function DocsStaticPage() {
  const { data: station, isLoading } = useGetStationQuery('alder-point')
  if (isLoading) return <p>Loading station...</p>
  return <p data-testid="notice">{station?.notice ?? 'Station unavailable'}</p>
}
