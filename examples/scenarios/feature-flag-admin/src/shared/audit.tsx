import type { AuditEntry } from '../types'

export function AuditTable({ entries }: { entries: AuditEntry[] }) {
  return (
    <ol data-testid="audit" data-env={entries[0]?.env}>
      {entries.map((entry) => (
        <li key={entry.id}>{entry.message}</li>
      ))}
    </ol>
  )
}
