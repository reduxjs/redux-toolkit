# Expected behavior

Written before the app code. Every row is an expectation taken from the RTK Query
docs, the Next docs, or plain user needs. A test that fails against this file is a
finding. It is not a reason to edit this file.

## Who sends a request

The mock API logs every request with a source:

- `rsc`: a Server Component's own `fetch`
- `ssr`: RTK Query running while React renders Client Components to HTML on the server
- `browser`: RTK Query in the browser

`ssr` should always be 0. Client Components have no access to the sign-in cookie
during server rendering, so a request sent from there is both a repeat and signed out.

## Flows

### 1. First load of `/tickets/1`

|                            |                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `rsc`                      | `/me` 1, `/inbox` 1, `/tickets/1` 1, `/customers/c1/history` 1, `/customers/c1/satisfaction` 1                        |
| `ssr`                      | 0                                                                                                                     |
| `browser`                  | 0                                                                                                                     |
| First HTML                 | agent name, unread count, every inbox row, ticket subject and all messages, "Loading history", "Loading satisfaction" |
| Later in the same response | history rows, satisfaction score                                                                                      |
| User sees                  | A readable page at once. Each slow panel replaces its own fallback.                                                   |

Must not happen: a hydration mismatch, any console error, history data in the first
chunk, the page waiting for the slow panel.

### 2. The satisfaction request fails on the server

- `rsc` satisfaction 1. `ssr` 0. `browser` 0 until the user acts.
- The rest of the page is unaffected. History still arrives.
- The panel shows "Could not load satisfaction" and a "Try again" button.
- The upstream error text appears nowhere in the response.
- One click on "Try again" sends exactly 1 `browser` request, shows the fallback, then the score.
- If the retry fails too, the panel shows the error again and stops. It does not loop.

### 3. Reply to a ticket

- `browser`: `POST /tickets/1/replies` 1, then `GET /tickets/1` 1 and `GET /inbox` 1.
- `rsc` and `ssr`: 0.
- The open ticket shows the reply. The inbox row shows the new last message. The unread count drops by one.
- No fallback appears over content that was already visible.

### 4. Reply, open another ticket, then Back

- Opening ticket 2: `rsc` sends ticket 2 and its customer's two requests. The layout's `/me` and `/inbox` are not sent again.
- `browser`: 0 for the navigation.
- Going Back: Next may reuse the payload it kept for ticket 1, which is from before the reply.
- The reply is visible in every frame after Back. The old message list never appears.
- The inbox row and the unread count keep the newer values.
- The same must hold when the user stays on ticket 2 long enough for ticket 1 to leave the client cache.
- The same must hold when the browser's clock is two minutes behind the server's.

### 5. Two agents

- `/me` and `/inbox` have the same cache key for both agents, so a shared store would mix them.
- Many page loads at once as Alice and Bob: no response contains the other agent's name or private tickets.
- Signing out and in as the other agent without a full reload: the first agent's data never appears.

### 6. Direct navigation from the inbox home page

- `/` renders with the layout data only. Clicking a ticket sends that ticket's requests from `rsc` once and 0 from `browser`.
- The slow panels show fallbacks, then stream in.

## One streamed entry, three ways to read it (`/lab/[hook]`)

`useQuery`, `useStartQuery` with `useReadQuery`, and `useSuspenseQuery` each read the
same hydrated entry.

| Entry                              | Settles               | `useQuery`                                  | `useStartQuery` + `useReadQuery` | `useSuspenseQuery`               |
| ---------------------------------- | --------------------- | ------------------------------------------- | -------------------------------- | -------------------------------- |
| succeeded before the page was sent | -                     | data in HTML, 0 browser requests            | same                             | same                             |
| pending, then succeeds             | after React hydrates  | loading, then data, 0 requests, no mismatch | same                             | same                             |
| pending, then succeeds             | before React hydrates | docs warn: hydration mismatch               | data, 0 requests, no mismatch    | same                             |
| pending, then fails                | after React hydrates  | error shown, 0 requests                     | error boundary, 0 requests       | error boundary, 0 requests       |
| pending, then fails                | before React hydrates | not documented                              | error boundary, 0 requests       | error boundary, 0 requests       |
| already failed                     | -                     | docs: 1 browser request on mount            | docs: 1 browser request on mount | docs: error boundary, 0 requests |

`ssr` requests: 0 in every cell.

## The `useMemo` hydration component

Works on first load, on a client navigation, on Back, and in `next dev` with
StrictMode. "Works" means: no browser request for hydrated data, no console errors
or warnings, and no older data replacing newer data.
