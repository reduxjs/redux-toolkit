# Findings

What happened when this app used RTK Query's hydration and Suspense APIs in TanStack Start, learned
from the docs only until the first version worked. Every result comes from a run unless it says
"from reading".

## Result

Hydration and Suspense work together in TanStack Start. The setup from the docs worked the first
time: awaited data is in the first HTML, pending reviews stream in, the browser repeats no loader
request, and there is no hydration mismatch.

| Setup                               | Lines | Covers                                                                            |
| ----------------------------------- | ----- | --------------------------------------------------------------------------------- |
| `src/connectRtkQueryLikeTheDocs.ts` | 22    | Queries that start in loaders                                                     |
| `src/connectRtkQuery.ts`            | 81    | The same, plus queries that start during render, live endpoints and store cleanup |

The larger file also needs one store option (`autoBatch: { type: 'tick' }` on the server). The hard
part is sending queries that start after the payload was taken; the rest is short.

## The five questions

### Does `includePending: true` output survive TanStack Start's serialization?

Yes. The promise arrives as pending and settles later in the same response. This also works for a
payload returned from a server function. A request that later fails arrives as
`{ error: { name: 'RedactedError', ... } }`: the error boundary shows, the original error text is not
in the HTML, and one retry click makes one request. A query ref returned from a loader survives too.

If the connection breaks before the promise settles, it never settles. See "A broken connection".

### Do TanStack's types accept the payload?

Not without a cast when it goes through `createRouter({ dehydrate })`. Two things are rejected, and
fixing only one is not enough (`tests/payload-types.ts`, checked by `pnpm typecheck`):

- `error: unknown` may not be serializable. It needs a serializable type.
- `promise: PromiseLike<...>` is not recognized as a promise. It needs to be `Promise<...>`.

With both changes the payload is accepted by `dehydrate`, and `api.util.hydrate` accepts it back,
with no cast. An adapter that assigns `router.options.dehydrate` on an `AnyRouter` needs no cast
today, because that skips the check.

### How do requests that start after the snapshot reach the browser?

They don't, with the setup from the docs. The related products start during render, so the server
requests them once and the browser requests them again. The docs warn about this. There is no error
or visible sign of it.

An adapter has to:

1. Remember which cache keys it has sent.
2. Return a `ReadableStream` of payloads next to the first payload.
3. Subscribe to the server store and send each new query as a pending entry.
4. Send what is left and close the stream in `router.serverSsr.onRenderFinished`.
5. Hydrate each payload in the browser as it arrives.
6. Send a query's data before React sends the HTML that uses it. See "Late store notifications".

### What happens to a three-page list when a newer one-page payload is hydrated?

With default options it becomes one page (24 products to 8), as the docs say. The documented
`shouldReplaceEntry` recipe works: 24 products stay. The cost, also documented, is that page one
stays old: a stock change to 7 in the new payload was not shown.

Leaving the list and coming back inside the app keeps all three pages and makes no requests, because
no new payload is involved.

### Does `onCacheEntryAdded` run for hydrated entries the way the docs say?

Yes (`tests/rtkq.test.ts`, and in the browser):

| Entry               | Default                                           | `runLifecycles: true`                                          |
| ------------------- | ------------------------------------------------- | -------------------------------------------------------------- |
| Fulfilled           | Never runs, even after subscribing and refetching | Runs, `cacheDataLoaded` resolves                               |
| Pending             | Never runs                                        | Runs at once, `cacheDataLoaded` resolves when the data arrives |
| Pending, then fails | Never runs                                        | Runs, `cacheDataLoaded` resolves after a successful refetch    |

With the default, live stock never starts for a product loaded on the server.

## RTK Query problems

### Late store notifications on the server

`store.subscribe` listeners hear about a query result about 10 ms late on the server. The default
batching waits for `requestAnimationFrame`, and falls back to a 10 ms timer where that doesn't exist.

- **Repro:** the `default batching` case in `tests/rtkq.test.ts`. It is marked `test.fail`, so the
  run reports it when RTK Query changes.
- **Trigger:** an adapter that sends late queries from `store.subscribe`, a query that starts during
  render and finishes within a few ms, and a connection that pauses between the HTML and the data.
  The browser then requests the data again. `tests/stream.test.ts` shows this with a proxy that
  pauses there; it failed before the store option was added and passes with it.
- **Likelihood:** low for one page load, but every adapter author will meet the ordering problem.
  With the default batching and a query that answers at once, the HTML came first in 60 of 60 loads.
  With a 3 ms delay it was 0 of 30. The setup from the docs is not affected.
- **Suggestion:** fix. Use `queueMicrotask` when there is no `requestAnimationFrame`. Not tried in
  RTK itself; `type: 'tick'` does the same thing and works here.

### A broken connection leaves a pending query loading

If the response is cut off while a pending entry is streaming, the page stays on "Loading reviews".
Leaving and coming back inside the app does not help, and no request or error is made. A reload does.

- **Repro:** the last test in `tests/stream.test.ts`.
- **Trigger:** a phone loses its connection, or the server restarts, during a slow query.
- **Likelihood:** uncommon, but it will happen on any busy site. It comes from promises over a
  stream, not only from RTK Query: the promise never settles, so RTK Query can't tell.
- **Suggestion:** simple fix only. Add a sentence to the docs. A timeout option is not worth it
  without reports.

### `shouldDehydrateQuery` is called for entries that are then left out

From reading, not run: `dehydrate` calls the callback before it checks that a pending entry has a
running request in this store. An adapter that records keys in the callback can mark such an entry as
sent. No realistic trigger found. Suggestion: skip, or swap the two checks if that code is open.

## Docs problems

| Tried to do                               | What the docs say                                       | What was right                                                                                                         | Likelihood                            | Suggestion                                                   |
| ----------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------ |
| Keep a live endpoint off on the server    | Only `runLifecycles` for hydration is covered           | A request in a server loader runs `onCacheEntryAdded` on the server too, so the endpoint needs a `typeof window` check | High for apps with live endpoints     | Fix                                                          |
| Turn on live updates in TanStack Start    | The option is in the notes, not in the TanStack example | `runLifecycles: true` in the router's `hydrate`, which only runs in the browser                                        | High for the same apps                | Fix: one sentence there                                      |
| Send the visitor's cookie from the server | Nothing                                                 | `createIsomorphicFn` with `getRequestHeader('cookie')` in `prepareHeaders`                                             | High: most apps with a login          | Fix: a short example or a link                               |
| Send queries that start during render     | "Start queries in loaders"                              | The six steps above                                                                                                    | Every adapter author, few app authors | Simple fix: document the steps, or leave them to the adapter |
| Clean up the server's store               | Nothing for TanStack Start                              | `router.serverSsr.onCleanup` with `resetApiState()`. What it saves in memory was not measured                          | Unknown                               | Skip until measured                                          |
| Pass the payload without a cast           | Shows a cast                                            | Needed because of the two types above                                                                                  | Everyone who follows the example      | Fix the types, then drop the cast                            |

## Where the app uses something else

- **Cart in the header:** plain `useGetCartQuery`, filled by the root loader. With Suspense, a failed
  cart request would take the header or the page down.
- **Awaited data in loaders:** `initiate(..., { subscribe: false })`, because the loader has to see
  the error to answer with 404 or 500.
- **Preloading on hover:** the router's own `preload`, which runs the same loader. No RTK Query
  prefetch call is needed.
- **Retrying a failed product:** `router.invalidate()`, because the loader threw, not a component.

## TanStack and test behavior worth knowing

- **TanStack Start does not stream to clients that look like bots**, and Playwright's default
  `HeadlessChrome` does. The first byte came after 1536 ms instead of 19 ms, with no loading state.
  Tests pass without ever seeing streaming. `playwright.config.ts` sets a normal browser name, and
  one test checks that the loading state is visible.
- When reviews fail, React logs one redacted error in the browser and the server log has the original
  error. A failed or missing product logs a console error for the HTTP status, and a failed one also
  logs the thrown error. `EXPECTED.md` says "no console errors, unless a flow says otherwise" and
  those flows don't mention them. The logging is normal; the expectation was incomplete.
