/**
 * Small checks of `dehydrate` and `hydrate` without Next or React.
 * Run with `pnpm --ignore-workspace repro`.
 */
import { configureStore } from '@reduxjs/toolkit'
import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function setup() {
  const server = { saved: ['alder-point'] }
  const api = createApi({
    baseQuery: fakeBaseQuery(),
    endpoints: (build) => ({
      saved: build.query<string[], void>({
        queryFn: () => ({ data: [...server.saved] }),
      }),
      // Reads the data first, then takes a while to answer
      slowSaved: build.query<string[], void>({
        queryFn: async () => {
          const data = [...server.saved]
          await wait(100)
          return { data }
        },
        serializeQueryArgs: () => 'saved(undefined)',
      }),
      nothing: build.query<undefined, string>({
        queryFn: () => ({ data: undefined }),
      }),
    }),
  })
  const makeStore = () =>
    configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (getDefault) => getDefault().concat(api.middleware),
    })
  return { api, server, makeStore }
}

const throughJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
const show = (label: string, value: unknown) =>
  console.log(`${label}: ${JSON.stringify(value)}`)

type Times = { startedTimeStamp?: number }
const laterStart = (incoming: Times, existing: Times) =>
  (incoming.startedTimeStamp ?? 0) > (existing.startedTimeStamp ?? 0)

/** The server reads, the browser saves and refetches, then the server's answer arrives. */
async function slowServerRead(compareStarts: boolean) {
  const { api, server, makeStore } = setup()
  const browser = makeStore()
  const onServer = makeStore()
  const { slowSaved } = api.endpoints

  await browser.dispatch(slowSaved.initiate())
  await wait(10)
  const slowRead = onServer.dispatch(slowSaved.initiate())
  await wait(10)
  server.saved.push('gull-rock')
  // A fast answer for the browser, stored under the same key
  await browser.dispatch(
    api.util.upsertQueryEntries([
      { endpointName: 'slowSaved', arg: undefined, value: [...server.saved] },
    ]),
  )
  await slowRead
  const payload = throughJson(onServer.dispatch(api.util.dehydrate()))
  browser.dispatch(
    api.util.hydrate(
      payload,
      compareStarts ? { shouldReplaceEntry: laterStart } : undefined,
    ),
  )
  return slowSaved.select()(browser.getState()).data
}

/** The browser edits its cached data after the server read, and does not refetch. */
async function editWithoutRefetch() {
  const { api, makeStore } = setup()
  const browser = makeStore()
  const onServer = makeStore()
  const { saved } = api.endpoints

  await browser.dispatch(saved.initiate())
  await wait(10)
  await onServer.dispatch(saved.initiate())
  await wait(10)
  browser.dispatch(
    api.util.updateQueryData('saved', undefined, (draft) => {
      draft.push('gull-rock')
    }),
  )
  browser.dispatch(
    api.util.hydrate(throughJson(onServer.dispatch(api.util.dehydrate()))),
  )
  return saved.select()(browser.getState()).data
}

/** A query that succeeded with `undefined` data. */
async function undefinedData() {
  const { api, makeStore } = setup()
  const onServer = makeStore()
  await onServer.dispatch(api.endpoints.nothing.initiate('a'))
  const payload = onServer.dispatch(api.util.dehydrate())
  const status = (sent: typeof payload) => {
    const browser = makeStore()
    browser.dispatch(api.util.hydrate(sent))
    return api.endpoints.nothing.select('a')(browser.getState()).status
  }
  return { direct: status(payload), json: status(throughJson(payload)) }
}

show('slow server read, default', await slowServerRead(false))
show('slow server read, comparing start times', await slowServerRead(true))
show('edit without a refetch', await editWithoutRefetch())
show('undefined data', await undefinedData())
