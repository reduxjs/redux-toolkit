/** Renders differently on the server on purpose, to check that the tests notice. */
export default function MismatchPage() {
  return <p>{typeof window === 'undefined' ? 'server' : 'browser'}</p>
}
