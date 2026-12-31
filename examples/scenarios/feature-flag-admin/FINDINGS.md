# Findings

The app was built with `useQuery`, then migrated one screen at a time using only `docs/rtk-query/usage/suspense.mdx` and TypeScript's output. RTK source was read after the first fully migrated version ran.

**One limit on the "docs only" result:** the list of user flows I started from also contained API advice, including `useDeferredValue` and deferring the ref. I had seen both answers before I needed them, so a team with only the docs would probably have taken longer than I did on the first two docs problems below.

## Result by screen

| Screen       | Recommendation      | Why                                                                                                                 |
| ------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Flag page    | Migrate             | Segments and usage start with the flag request, not after it. Every panel gets an error state.                      |
| Flag list    | Optional            | Behaves the same while requests succeed. Loses the automatic retry when the user returns after a failed first load. |
| Audit log    | Leave on `useQuery` | One polling request, so there is nothing to start earlier. Stops recovering by itself after a failed first load.    |
| Header count | Leave on `useQuery` | Needs `selectFromResult`, which the Suspense hooks don't support.                                                   |

The `mixed` build is this recommendation, with only the flag page migrated. The `suspense` build migrates all three screens.

## RTKQ problems

### 1. A failed `useStartQuery` request is sent again, and the error can stay up over good data

- **Trigger:** `useStartQuery(id)` in a parent, `id` changed inside `startTransition` or read through `useDeferredValue`, and the new request fails. The docs recommend this pattern. I hit it in the flag page's first version by switching to an environment that didn't have the flag.
- **What happens:** the request fails, the error screen commits, and the same request is sent again at once. If the second one succeeds, the cache holds the data but the error screen stays until the user presses Retry.
- **Repro:** `repro/main.tsx`, case `startQueryTransition`. Two failing tests in `tests/repro.spec.ts`.
- **Cause (from reading the source):** `useStartQuery` avoids resending during render, but its subscription effect then runs a normal `initiate`, which refetches an entry that failed without data. RTK's `queryRefsTransitions.test.tsx` expects this second request.
- **Not affected:** `useSuspenseQuery`, because the component that throws never commits. Also `useStartQuery` with the current argument and a deferred ref, which is what the app uses.
- **Likelihood:** moderate for the extra request, since any 404 or 500 after an argument change causes it. Low for the error over good data, which needs a brief failure.
- **Recommendation:** fix. When the entry's failure belongs to the request this hook started, the first subscription should not refetch it. I have not tried a fix. If it is not fixed, the docs should show the deferred ref.

### 2. An optimistic value goes back and forward when toggles overlap

- **Trigger:** toggle a second flag while the first toggle's refetch is running. The refetch was answered before the second change was saved, so it overwrites the optimistic value until the next refetch.
- **Repro:** flow 7, which fails the same way in every build, including plain `useQuery`.
- **Recommendation:** skip for this release. It is existing behavior and not related to Suspense.

## API limits

### A failed first load no longer recovers by itself

With `useQuery`, a failed first load recovers when the next poll succeeds, or when the user leaves the screen and comes back. With `useSuspenseQuery`, the component is unmounted by the error boundary, so polling stops, and a new mount throws the cached error without sending a request. The user has to press Retry. The flag page does retry on return, because `useStartQuery` runs above its boundary.

The docs do say that `useSuspenseQuery` does not retry while the failed entry is cached. They don't say that polling stops or that this differs from `useQuery`. Three flow 15 tests fail on the `suspense` build for this reason. Any team migrating a polling screen, or an app with tabs, can hit it.

**Recommendation:** document it. Don't change the behavior without a design for retry loops.

### No `selectFromResult`

Already documented. It kept the header on `useQuery`, which works well next to migrated screens.

## Docs problems

### 1. `startTransition` does not work when the argument is in Redux

- **Trying to do:** keep the old rows when the environment changes.
- **Docs say:** "Change `id` inside `startTransition`". Both main sections say it, and nothing else is offered.
- **What happened:** wrapping the Redux dispatch still showed the skeleton for the whole request, with no warning. React does not treat external store updates as transitions.
- **What works:** `useDeferredValue` on the selected value.
- **Likelihood:** high. Filters and selected IDs in Redux are common among RTKQ users.
- **Recommendation:** fix the docs. This is the most important docs change. Show `useDeferredValue` for values from Redux or any other external store.

### 2. Nothing says to defer the ref with `useStartQuery`

I deferred the argument first, following the `useSuspenseQuery` pattern, and hit the first RTKQ problem above. Calling `useStartQuery` with the current argument and passing `useDeferredValue(ref)` down avoids it. **Recommendation:** one short example.

### 3. The error section stops before the argument changes

The example has a Retry button but doesn't show how to clear the error when `id` changes. That needs `resetKeys` with the _deferred_ value. With the current value, the app sent the old failed request again and showed the skeleton. **Recommendation:** add `resetKeys` to the example and one sentence.

### 4. A panel with its own boundary can hold back the page

When the environment changes, a slow usage panel kept the entire old flag page on screen, because React does not show an existing boundary's fallback during a deferred update. Adding `key={env}` to the panel's boundary fixed it. This is React behavior. **Recommendation:** one sentence with a link to React's docs.

### 5. There is no migration section

The useful parts are a mapping from `isLoading`, `isError`, `refetch`, `currentData`, `skipToken` and `selectFromResult`, plus which screens to leave alone. **Recommendation:** a short section.

## Migration notes

### Audit log (first)

- **Changed:** `isLoading` and `isError` branches became a boundary. The environment is deferred.
- **Simpler:** `data` is always defined in the table component.
- **Worse:** two components in place of one, and `refetch` became `resetQueryError('getAudit', arg)`. No automatic recovery after a failed first load.
- **Decision:** worked, but I would put it back on `useQuery`.

### Flag list (second)

- **Changed:** the environment and the debounced search are both deferred. The dimmed state compares current and deferred values, replacing `data !== currentData`.
- **Simpler:** the table component has no loading or error code.
- **Worse:** the reset key has to include every part of the argument.
- **Shared cache entry:** the header's `useQuery` and the list's `useSuspenseQuery` read the same entry. It was requested once, toggles updated both together, and Retry on the list also filled in the header.

### Flag page (third)

- **Changed:** the parent starts the flag, segments and usage together. Rules still waits for the flag because it needs `rulesetId`. `skipToken` is gone.
- **Simpler:** the rules panel no longer checks whether two queries have loaded.
- **Better:** a slow segments or usage request starts one round trip earlier. The old rules panel had no error state and showed its skeleton forever.
- **Worse:** the longest screen in the app, with six deferred or started values, three boundaries and keys on two of them. Retry for the rules panel has to name both endpoints it reads. It sent only the failed one, as documented.

### Size

The three screens are 142 lines with `useQuery` and 256 with Suspense, including the shared boundary component. The production JavaScript is the same size either way (106.7 kB gzipped).

## Guesses that were wrong

- I expected a new object passed to `useDeferredValue` to stay "stale" forever. It settles after an extra render.
- I expected a child `useQuery` under a migrated parent to send a second request when the first load failed. It sent one.
- I expected `resetKeys` on the current value to show the old error again. It recovers, but with the extra request and skeleton described above.
