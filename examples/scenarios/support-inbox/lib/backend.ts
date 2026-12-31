import { cookies } from 'next/headers'

export const getAgentId = async () => (await cookies()).get('agent')?.value

/** Loads from the backend as the signed-in agent. Server Components only. */
export async function fetchBackend<T>(path: string): Promise<T> {
  const agent = await getAgentId()
  const response = await fetch(`http://localhost:4330/${path}`, {
    cache: 'no-store',
    headers: { 'x-source': 'rsc', 'x-agent': agent ?? '' },
  })
  if (!response.ok) {
    throw new Error(`${response.status} ${await response.text()}`)
  }
  return (await response.json()) as T
}
