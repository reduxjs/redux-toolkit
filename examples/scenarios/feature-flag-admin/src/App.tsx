import { useGetFlagsQuery } from './api'
import { useHashPath } from './hooks'
import * as query from './query'
import {
  environmentChanged,
  selectEnvironment,
  useAppDispatch,
  useAppSelector,
} from './store'
import * as suspense from './suspense'
import type { Environment } from './types'

declare const __SUSPENSE_SCREENS__: string[]

const uses = (screen: string) => __SUSPENSE_SCREENS__.includes(screen)

const FlagListScreen = uses('list')
  ? suspense.FlagListScreen
  : query.FlagListScreen
const FlagDetailScreen = uses('detail')
  ? suspense.FlagDetailScreen
  : query.FlagDetailScreen
const AuditScreen = uses('audit') ? suspense.AuditScreen : query.AuditScreen

function EnabledCount({ env }: { env: Environment }) {
  const { enabled, total } = useGetFlagsQuery(
    { env, search: '' },
    {
      selectFromResult: ({ currentData }) => ({
        enabled: currentData?.filter((flag) => flag.enabled).length,
        total: currentData?.length,
      }),
    },
  )
  return (
    <span data-testid="enabled-count">
      {total === undefined ? '…' : `${enabled} of ${total} enabled`}
    </span>
  )
}

function EnvironmentPicker({ env }: { env: Environment }) {
  const dispatch = useAppDispatch()
  return (
    <select
      aria-label="Environment"
      value={env}
      onChange={(event) =>
        dispatch(environmentChanged(event.target.value as Environment))
      }
    >
      <option>production</option>
      <option>staging</option>
      <option>development</option>
    </select>
  )
}

function Screen() {
  const path = useHashPath()
  if (path === '/audit') return <AuditScreen />
  const flagKey = path.match(/^\/flags\/(.+)$/)?.[1]
  return flagKey ? (
    <FlagDetailScreen key={flagKey} flagKey={flagKey} />
  ) : (
    <FlagListScreen />
  )
}

export function App() {
  const env = useAppSelector(selectEnvironment)
  return (
    <>
      <header>
        <a href="#/flags">Flags</a> <a href="#/audit">Audit log</a>{' '}
        <EnvironmentPicker env={env} /> <EnabledCount env={env} />
      </header>
      <main>
        <Screen />
      </main>
    </>
  )
}
