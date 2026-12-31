import { useMemo, useState } from 'react'
import type { AppProps } from 'next/app'
import { Provider } from 'react-redux'
import { Header } from '../components/Header'
import { hydrateAll, type PageProps } from '../payloads'
import { makeStore } from '../store'

export default function App({ Component, pageProps }: AppProps<PageProps>) {
  const [store] = useState(() => makeStore())
  const { payloads, ...rest } = pageProps

  // Not an effect: the pages below read this data in their first render
  useMemo(() => {
    if (payloads) hydrateAll(store, payloads)
  }, [store, payloads])

  return (
    <Provider store={store}>
      <Header />
      <main>
        <Component {...rest} />
      </main>
    </Provider>
  )
}
