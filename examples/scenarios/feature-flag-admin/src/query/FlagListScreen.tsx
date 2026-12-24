import { useState } from 'react'
import { useGetFlagsQuery } from '../api'
import { useDebounced } from '../hooks'
import { FlagTable } from '../shared/flags'
import { Dimmed, ErrorPanel, Skeleton } from '../shared/ui'
import { selectEnvironment, useAppSelector } from '../store'

export function FlagListScreen() {
  const env = useAppSelector(selectEnvironment)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search, 300)
  const { data, currentData, isLoading, isError, error, refetch } =
    useGetFlagsQuery({ env, search: debouncedSearch })
  const stale = data !== currentData

  let content
  if (isLoading) content = <Skeleton name="list" />
  else if (isError && !currentData)
    content = <ErrorPanel name="list" error={error} onRetry={refetch} />
  else if (data)
    content = (
      <Dimmed when={stale} name="list">
        <FlagTable flags={data} stale={stale} />
      </Dimmed>
    )

  return (
    <>
      <h1>Flags</h1>
      <input
        type="search"
        aria-label="Search flags"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {content}
    </>
  )
}
