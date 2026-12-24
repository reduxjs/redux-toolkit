import { useState } from 'react'
import { useUpdateFlagMutation } from '../api'
import type { Flag, Rule, Segment, Usage } from '../types'

export function FlagToggle({
  flag,
  disabled,
}: {
  flag: Flag
  disabled: boolean
}) {
  const [updateFlag, { isError }] = useUpdateFlagMutation()
  return (
    <>
      <label>
        <input
          type="checkbox"
          role="switch"
          aria-label={`Enable ${flag.name}`}
          checked={flag.enabled}
          disabled={disabled}
          onChange={(event) =>
            updateFlag({
              env: flag.env,
              key: flag.key,
              patch: { enabled: event.target.checked },
            })
          }
        />
        {flag.enabled ? 'On' : 'Off'}
      </label>
      {isError && <span role="alert"> Could not save</span>}
    </>
  )
}

export function FlagTable({
  flags,
  stale,
}: {
  flags: Flag[]
  stale: boolean
}) {
  if (flags.length === 0) return <p>No flags match.</p>
  return (
    <table data-testid="flag-table" data-env={flags[0].env}>
      <tbody>
        {flags.map((flag) => (
          <tr key={flag.key}>
            <td>
              <a href={`#/flags/${flag.key}`}>{flag.name}</a>
            </td>
            <td>{flag.description}</td>
            <td>
              <FlagToggle flag={flag} disabled={stale} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function FlagSummary({ flag, stale }: { flag: Flag; stale: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [updateFlag, { isError }] = useUpdateFlagMutation()
  return (
    <section data-testid="flag-summary" data-env={flag.env}>
      <h2>{flag.name}</h2>
      <FlagToggle flag={flag} disabled={stale} />
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            updateFlag({
              env: flag.env,
              key: flag.key,
              patch: { description: draft },
            })
            setEditing(false)
          }}
        >
          <input
            aria-label="Description"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button disabled={stale}>Save</button>
        </form>
      ) : (
        <p>
          <span data-testid="description">{flag.description}</span>{' '}
          <button
            disabled={stale}
            onClick={() => {
              setDraft(flag.description)
              setEditing(true)
            }}
          >
            Edit
          </button>
        </p>
      )}
      {isError && <p role="alert">Could not save the description</p>}
    </section>
  )
}

export function RulesTable({
  rules,
  segments,
}: {
  rules: Rule[]
  segments: Segment[]
}) {
  return (
    <ul data-testid="rules">
      {rules.map((rule) => (
        <li key={rule.id}>
          {segments.find((s) => s.key === rule.segmentKey)?.name ??
            rule.segmentKey}
          : {rule.percent}%
        </li>
      ))}
    </ul>
  )
}

export function UsageView({ usage }: { usage: Usage }) {
  return (
    <p data-testid="usage">
      {usage.evaluations} evaluations, {usage.enabledPercent}% enabled
    </p>
  )
}