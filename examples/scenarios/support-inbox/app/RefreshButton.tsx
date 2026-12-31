'use client'

import { useRouter } from 'next/navigation'

/** Runs every Server Component on the page again, which brings new payloads. */
export function RefreshButton() {
  const router = useRouter()
  return <button onClick={() => router.refresh()}>Refresh</button>
}
