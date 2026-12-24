# Findings

What happened when this app was written from the RTK Query Suspense docs and types. The first version followed the docs. The RTK source was read only after the app worked, to explain the double request.

The scenario description for this app already mentioned three things, so they were not found from the docs alone: that `useStartQuery` could resend a failing request, that a ref can be passed through `useDeferredValue`, and that `startTransition` does not help with store or URL state.

## Result of the first version

12 of 29 tests failed. One was a wrong assertion in a test. The rest come from the bug and the first three docs problems below.

## RTKQ bug

### A failed request is sent twice when its render had not committed

- **Trigger:** the arg of `useStartQuery` changes inside a transition, and the new request fails with nothing cached. The user clicks a deleted build, or the server returns a 500 for a new filter. React Router's `<BrowserRouter>` wraps navigation in a transition by default, so an app with URL state can hit this without calling `startTransition`.
- **Expected:** 1 request, then the error.
- **Actual:** 2 requests, then the error. It stops at 2. If the second request succeeds, the error stays on screen until the user retries.
- **Cause:** the request starts during render. React waits on it, so the component has not committed when it fails. The error then commits, and the subscription effect of `useStartQuery` runs for the first time with the new arg. It finds a failed entry with no data and requests it again. Logged actions show the first request with `subscribe: false` (the render) and the second with `subscribe: true` (the effect).
- **Not affected:** `useSuspenseQuery` in the same transition, and an urgent update with `useDeferredValue(ref)`. Both send 1 request.
- **Known already:** RTK's `queryRefsTransitions.test.tsx` expects the second request.
- **Repro:** `src/repro.tsx`, cases `transition` and `router`. The 6 tests for them in `tests/repro.spec.ts` fail on purpose, with failures after 5, 150 and 600 ms.

## Docs problems

### React Router's default transitions hold back the URL

- **Trying to:** keep filters in the URL and keep the old rows on screen while new ones load.
- **Guessed:** wrap the URL update in `startTransition`, as the page says to do for `id`.
- **What happened:** the select kept its old value, letters typed into the search box were lost, and the clicked row was not highlighted until data arrived. Removing `startTransition` does not help, because React Router adds its own. `useDeferredValue(ref)` does not help either, because the whole update is already a transition. The same page with `useQuery` updates at once.
- **What works:** `<BrowserRouter useTransitions={false}>`, plus `useDeferredValue(ref)` for content that should stay on screen.

### The error boundary example does not recover when the arg changes

- **Trying to:** choose another build after one failed.
- **Guessed:** the `PostPage` example handles it, since it takes `id` as a prop.
- **What happened:** the new build loaded, but the old error stayed on screen.
- **What works:** `resetKeys={[ref]}` on the boundary, or a `key` on the component that contains it.

### Keeping old content is only described with `startTransition`

- **Trying to:** update a filter control at once, keep the old rows, and mark them as pending.
- **What happened:** `startTransition` delays the control as well, because the control and the query use the same state. It also cannot cover browser back and forward, which do not go through the app's `startTransition`.
- **What works:** `const shownRef = useDeferredValue(ref)`, with `shownRef !== ref` as the pending flag. The page does not mention `useDeferredValue`.

### When a ref changes is not fully described

- **Trying to:** pass a filter object that is rebuilt on every render.
- **Guessed:** it might need `useMemo`.
- **What is right:** it does not. Args with equal contents give the same ref. The page only says a new ref is returned when the arg changes.

## What worked from the docs alone

- Types: the first typecheck passed, using `TypedQueryRef` and `TypedInfiniteQueryRef`.
- Opening a link to a build sends its 3 requests in parallel.
- The slow test results panel loads, fails and retries without affecting the rest of the pane.
- `startQuery` on hover or focus, then reading the ref in a dialog, sends 1 request in total.
- "Rerun build" refreshes the header, test results and loaded pages in place, with no skeleton. A failed refresh keeps the old data.
- Infinite scroll with `useStartInfiniteQuery` and `useReadQuery`.
- Development mode with StrictMode sends the same number of requests as production in the 7 flows tested.

## Where the app does something the docs do not show

- `useDeferredValue` for the build list, instead of `startTransition`.
- `key={buildId}` on the detail pane. A different build should show a skeleton, not the old build.
- No flow used `useQuery`. None was clearly better with it once React Router's transitions were off.
