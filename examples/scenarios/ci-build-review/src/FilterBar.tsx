import type { BuildFilters } from './types.ts'

interface FilterBarProps {
  filters: BuildFilters
  onChange: (filters: BuildFilters) => void
}

export function FilterBar({ filters, onChange }: FilterBarProps) {
  return (
    <header>
      <label>
        Status{' '}
        <select
          value={filters.status}
          onChange={(e) => onChange({ ...filters, status: e.target.value })}
        >
          <option value="">All</option>
          <option value="passed">Passed</option>
          <option value="failed">Failed</option>
          <option value="running">Running</option>
        </select>
      </label>
      <label>
        Branch{' '}
        <select
          value={filters.branch}
          onChange={(e) => onChange({ ...filters, branch: e.target.value })}
        >
          <option value="">All</option>
          <option value="main">main</option>
          <option value="feature/login">feature/login</option>
          <option value="fix/cache">fix/cache</option>
        </select>
      </label>
      <label>
        Search{' '}
        <input
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
        />
      </label>
    </header>
  )
}
