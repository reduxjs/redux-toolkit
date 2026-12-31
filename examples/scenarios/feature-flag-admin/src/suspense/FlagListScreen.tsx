import { useDeferredValue, useState } from 'react'
import { api, useSuspenseGetFlagsQuery } from '../api'
import type { FlagsArg } from '../api'
import { useDebounced } from '../hooks'
import { FlagTable } from '../shared/flags'
import { Dimmed } from '../shared/ui'
import { selectEnvironment, useAppDispatch, useAppSelector } from '../store'
import { QueryBoundary } from './QueryBoundary'

export function FlagListScreen() {
  const env = useAppSelector(selectEnvironment)
  const dispatch = useAppDispatch()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search, 300)

  const deferredEnv = useDeferredValue(env)
  const deferredSearch = useDeferredValue(debouncedSearch)
  const stale = deferredEnv !== env || deferredSearch !== debouncedSearch
  const arg: FlagsArg = { env: deferredEnv, search: deferredSearch }

  return (
    <>
      <h1>Flags</h1>
      <input
        type="search"
        aria-label="Search flags"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <QueryBoundary
        name="list"
        resetKey={`${deferredEnv}/${deferredSearch}`}
        onRetry={() => dispatch(api.util.resetQueryError('getFlags', arg))}
      >
        <FlagList arg={arg} stale={stale} />
      </QueryBoundary>
    </>
  )
}

function FlagList({ arg, stale }: { arg: FlagsArg; stale: boolean }) {
  const { data } = useSuspenseGetFlagsQuery(arg)
  return (
    <Dimmed when={stale} name="list">
      <FlagTable flags={data} stale={stale} />
    </Dimmed>
  )
}
