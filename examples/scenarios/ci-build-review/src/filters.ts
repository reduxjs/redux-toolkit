import { useSearchParams } from 'react-router'
import type { BuildFilters } from './types.ts'

export function useBuildFilters() {
  const [params, setParams] = useSearchParams()
  const filters: BuildFilters = {
    status: params.get('status') ?? '',
    branch: params.get('branch') ?? '',
    q: params.get('q') ?? '',
  }
  const setFilters = (next: BuildFilters) =>
    setParams(Object.entries(next).filter(([, value]) => value !== ''))

  return { filters, setFilters }
}
