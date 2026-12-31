# Findings

RTK Query hydration and Suspense hooks in Next 16.5.3 (App Router, Turbopack) with React 19.3.1.
The app was first built from the docs alone. The library source was read afterwards, to explain failures.

Result: 43 production tests, 38 pass. 35 development tests (StrictMode), 33 pass.
The failing tests are kept. Each one is explained below.

## RTK Query bug

### `useStartQuery` sends a request during server rendering when the hydrated entry had already failed

- **Trigger:** the server waits for a query, it fails, and the failed entry is in the payload.
  `dehydrate()` includes failed entries by default. A Client Component then reads it with
  `useStartQuery` and `useReadQuery`.
- **What happens:** the failing backend gets three requests: the Server Component's, one from server
  rendering, and one from the browser. The server rendering request has no user cookie. Its raw error
  replaces the redacted error in the server's store and is written to the server log. In development the
  browser console also prints it. React reports error #419.
- **Expected:** the docs say the request is sent "when the component mounts", so 0 during server
  rendering. `useQuery` and `useSuspenseQuery` both send 0.
- **Cause:** `useStartQuery` calls `startQuery` in a `useMemo`. It reuses a failed request only if the
  hook itself started that request in a render that has not committed. A hydrated failure is not in that
  list, so `startQuery` fetches again.
- **Repro without Next:** `node repro/start-query-failed-entry.ts`
- **Failing test:** `start: entry that already failed`
- **How likely:** uncommon. It needs an awaited query, a failure and this hook together.
- **Recommendation:** simple fix only: do not start a request for a failed entry while rendering on the
  server. Not tried here. React would probably still report #419, because the server render still throws.

## Behavior that depends on timing

### A streamed request that fails: `useStartQuery` and `useQuery` retry it only if it failed before hydration

| Hook                             | Fails after hydration     | Fails before hydration                     |
| -------------------------------- | ------------------------- | ------------------------------------------ |
| `useQuery`                       | error, 0 browser requests | hydration mismatch, then 1 browser request |
| `useStartQuery` + `useReadQuery` | error, 0 browser requests | 1 browser request                          |
| `useSuspenseQuery`               | error, 0 browser requests | error, 0 browser requests                  |

- If the result has arrived when `hydrate` runs, the entry is written as already failed, and these two
  hooks retry failed entries on mount.
- A backend that fails fast will often fail before the page's scripts have loaded, so this is a common way
  to see a server failure. The result is one extra request, not a loop.
- **Failing tests:** `start: pending entry fails before hydration` and `server failure before hydration`.
  `EXPECTED.md` asked for the error with no request.
- **Recommendation:** fix the docs only. State the rule under "Failed requests", and recommend
  `useSuspenseQuery` when the error should stay until the user retries.

## API limits

### Back can show data from before the user's own change

- **Trigger:** open ticket 1, reply, open ticket 2, wait until ticket 1 leaves the client cache
  (`keepUnusedDataFor`, 60 seconds), press Back. Next reuses the payload it kept from before the reply. The cache
  has no entry to compare it with, so `hydrate` accepts it.
- **What the user sees:** the ticket without their reply. No request is sent and nothing corrects it.
- Back within a few seconds is correct: the newer client entry wins, with 0 requests.
- **Failing test:** `Back after ticket 1 left the client cache still shows the reply`
- **Workaround, tested:** `refetchOnMountOrArgChange: 30` sends 1 request on Back. The old list shows
  briefly before the reply appears. Any number up to `keepUnusedDataFor` should work, because the kept
  payload is at least that old by then.
- **How likely:** likely in any app with edits and Back navigation.
- **Recommendation:** fix the docs. "This makes it safe ... to hydrate several payloads as the user
  navigates" is only true while the entry is still in the cache. The App Router section should show
  `refetchOnMountOrArgChange`. No library change: `hydrate` cannot know about an entry that was removed.

### A browser clock behind the server's lets an old payload replace newer data

- **Trigger:** the same flow, without the wait, on a computer whose clock is two minutes slow. The reply disappears
  with 0 requests, because the server's older timestamp looks newer than the client's.
- **Failing test:** `Back with the browser clock two minutes behind the server still shows the reply`
- **How likely:** uncommon. The clock has to be behind by more than the time between the page load and the
  change.
- **Recommendation:** docs only. The page mentions a wrong server clock. It should name the browser's clock
  too, and say what the user sees.

## Docs

| Topic                                        | Problem                                                                              | What turned out to be right                                                                                                        | Recommendation     |
| -------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Importing the API file in a Server Component | The page doesn't say if it works, and only shows importing its type                  | It works, from both `query/react` and `query`: create a store, `initiate`, `dehydrate`. Hooks can't be called there.               | Add one sentence   |
| Plain `useQuery` with a streamed entry       | The mismatch warning is correct, but only mentions data                              | A request that fails before hydration also causes a mismatch                                                                       | Add "or the error" |
| Error boundaries and the first HTML          | Not mentioned                                                                        | React doesn't run error boundaries on the server. The HTML has the `<Suspense>` fallback, and the error UI appears in the browser. | Add one sentence   |
| Server logs                                  | Not mentioned                                                                        | Next logs every failure a Suspense hook throws during server rendering, as `Error: {"message": ...}`                               | Skip               |
| `shouldReplaceEntry` types                   | `existing.data` is not typed by endpoint, so the infinite query example needs a cast | The cast works                                                                                                                     | Simple fix only    |

## What worked as documented

- The `HydrateApi` component with `useMemo`: first load, navigation, `router.refresh()`, and
  Back while the entry is still cached, in production and in development with StrictMode.
- Pending entries go from a Server Component to the browser through Next. The browser sends no request.
- Both Suspense hooks hydrate a streamed entry with no mismatch, whether it succeeds before or after hydration.
- `resetQueryError` in the error boundary retries with one request. A failed retry stops.
- 40 page loads at once for two agents never mixed their data.
- The first version compiled and built without changes to the documented code.

## Where the app doesn't use the new hooks

- **Ticket, inbox and current agent:** plain `useQuery`. The server waits for them, so the data is in the
  first HTML and Suspense adds nothing.
- **Switching agents:** `StoreProvider` has `key={agentId}`, so a new agent gets a new store. The docs
  don't cover a sign-in that changes without a full reload.
