# Findings

What happened when this app was built from the docs, then run in Chromium against a production build (Next 16.5.3, React 19.3.1, the packed RTK build).

**Result:** hydration worked for every ordinary flow. Data was in the first HTML, the browser did not repeat requests, two API slices worked side by side, polling continued from the server's value, and no user saw another user's data. Two tests fail, and both show older server data replacing newer browser data in uncommon timing.

## Problems in the API

### 1. A slow server read replaces a newer browser read

- **Test (fails):** "save while a slow navigation to the saved page is running". `pnpm --ignore-workspace repro` shows the same without Next.
- **Sequence:** Next's server reads `/saved`. The user saves a station and the browser refetches the list. The server's slower answer arrives last. The saved station disappears and stays gone until something refetches.
- **Cause:** `hydrate` compares `fulfilledTimeStamp`, the time each request finished. The server's request started earlier but finished later, so it counts as newer.
- **Who hits it:** few users. It needs a change during a slow navigation. The result is wrong data that does not correct itself.
- **Fix:** compare `startedTimeStamp` when both sides have it. The payload already contains it. In the repro, passing this as `shouldReplaceEntry` keeps the newer data:

  ```ts
  shouldReplaceEntry: (incoming, existing) =>
    (incoming.startedTimeStamp ?? 0) > (existing.startedTimeStamp ?? 0)
  ```

- **Recommendation:** simple fix only.

### 2. A browser clock that is behind brings old data back

- **Test (fails):** "Back to a static page keeps the newer notice (browser clock two minutes behind)".
- **Sequence:** a page is rebuilt. A browser whose clock is two minutes slow opens it, refetches and gets a newer notice, then goes Back and Forward. The old notice returns, because the server's timestamp is later than the browser's.
- **Who hits it:** very few users. The payload must have been created within the clock difference.
- **Recommendation:** skip. The docs already say that clocks affect the result. Comparing start times does not fix this one.

### 3. `originalArgs: undefined` for an endpoint with no argument

- Next rejects the payload in development and in `next build`. See question 1 below.
- **Who hits it:** most Pages Router apps that skip the documented JSON step. The error is clear and appears on the first run.
- **Recommendation:** fix. It is a small change in `dehydrate`. Keep the JSON step in the docs, because undefined fields inside arguments or data are still rejected.

### 4. A query that succeeded with `undefined` data is lost in JSON

- JSON drops the `data` field, then `hydrate` skips the entry. It warns in development. The browser fetches again.
- **Who hits it:** almost nobody on a server-rendered page.
- **Recommendation:** skip.

### 5. An edit with `updateQueryData` does not make the entry newer

- An entry edited in the browser keeps its old timestamp, so a payload that was read before the edit replaces it. Shown in the repro, not in a page.
- **Who hits it:** few. The server read must fall between the browser's fetch and its edit, with no refetch after the edit.
- **Recommendation:** skip. An invalidation after the mutation avoids it, apart from problem 1.

## The five questions

### 1. Does Next reject `dehydrate()` output for an endpoint with no argument?

Yes, in development (status 500) and in `next build` for `getStaticProps` (the build fails):

```
Error serializing `.payload.queries[0].originalArgs` returned from `getServerSideProps` in "/experiments/raw/[case]".
Reason: `undefined` cannot be serialized as JSON. Please use `null` or omit this value.
```

`getServerSideProps` in production does not check, and returned 200 for the same payload. So the error cannot first appear in production for those pages.

- **What a user writes:** `JSON.parse(JSON.stringify(payload))`, as the docs show.
- **Smallest fix in RTK:** in `dehydrate`, leave out `originalArgs` when it is undefined. The dev tests apply that change to the payload, and Next accepts it. `hydrate` already accepts an entry without the field.

### 2. Does anything else fail the check?

| Settled entry                         | Next in development                                       |
| ------------------------------------- | --------------------------------------------------------- |
| With an argument                      | accepted                                                  |
| Failed request, thrown error          | accepted, because errors are replaced with a plain object |
| `null` data                           | accepted                                                  |
| No argument, successful or failed     | rejected at `originalArgs`                                |
| Infinite query with no argument       | rejected at `originalArgs`                                |
| `undefined` field inside the argument | rejected at `originalArgs.region`                         |
| `undefined` field inside the data     | rejected at `data.region`                                 |
| `Date` inside the data                | rejected at `data.at`, as a non-JSON type                 |

The JSON step fixes every row except `Date`, which it turns into a string. An infinite query whose first page parameter is `undefined` still refetches the right first page after the JSON step.

### 3. What does a page with hours-old static data do?

By default the old data stays, with no request. With `refetchOnMountOrArgChange: 60` on the hook, the old notice shows first, one request runs, and the new notice replaces it with no loading state.

It can be found, but not easily. The Pages Router section says only "the data is as old as the build" and links to "Old data" much further down. The option should be in a `getStaticProps` example.

### 4. Does hydrating again on navigation replace newer data?

Normally no. With data hours old, Back and Forward kept the newer notice, with no flash of the old one. Problems 1 and 2 are the exceptions.

There is one related case. If the entry has expired (60 seconds unused by default), Back shows the static page's old data again, then updates it.

### 5. Moving from next-redux-wrapper or `extractRehydrationInfo`

This comparison comes from the docs, the RTK source and general knowledge of the wrapper. The old version was not built. Old line counts are estimates.

|                  | Old                                                                                  | New                                                                           |
| ---------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Each `createApi` | `extractRehydrationInfo` and a `HYDRATE` type guard, returning `any` (about 8 lines) | nothing                                                                       |
| Store            | `createWrapper(makeStore)`                                                           | `makeStore`                                                                   |
| Each page        | `wrapper.getServerSideProps((store) => async (context) => ...)`                      | a plain function that creates a store and returns the payloads (2 more lines) |
| `_app`           | the wrapper's hook creates the store and hydrates                                    | create the store, and hydrate in `useMemo` (about 4 lines)                    |
| Shared code      | none                                                                                 | `src/payloads.ts`, 21 lines with types, for two APIs                          |

The amount of code is about the same for two APIs. These are the differences that matter:

- **Newer data:** the old reducer code writes every settled entry over the existing one, with no age check. `hydrate` compares ages.
- **Errors:** `hydrate` payloads replace error details. The old way sends whatever is in the state.
- **Other slices:** the wrapper also sends the rest of the Redux state. `dehydrate` covers RTK Query only, so an app that hydrates other slices still needs its own code for them.
- **Dependency:** next-redux-wrapper 8.1.0 was last published in February 2023.

**Steps to move:** remove `extractRehydrationInfo` and the wrapper, create the store in `_app`, hydrate there, and return the payloads from each page.

## Problems in the docs

| What I was trying to do                                | What was missing or wrong                                                                                                                                                    | What turned out to be right                                                         | Recommendation                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------- |
| Find how to server-render with Next                    | The Server Side Rendering page teaches only next-redux-wrapper and does not link to the hydration page                                                                       | Use the hydration page                                                              | Fix. Most Pages Router users will land there |
| Use `getStaticProps`                                   | "Works the same way" is not enough. The documented code stores a failed request as a good page, and serves "Station unavailable" to everyone until the next rebuild (tested) | Throw on failure, so Next keeps the last good page, and set an age limit            | Fix, with an example                         |
| Fetch the signed-in user's data on the server          | No example of passing the request's cookie on                                                                                                                                | `makeStore({ cookie })`, the thunk `extraArgument`, and `extra` in `prepareHeaders` | Fix. Every signed-in page needs it           |
| Use two APIs on a page                                 | One line: "Each API has its own payload"                                                                                                                                     | One props object with a payload for each                                            | Simple fix: a short example                  |
| Look up `dehydrate` and `hydrate` in the API reference | The API slice utilities page has no entries for them                                                                                                                         | The options are at the end of the hydration page                                    | Simple fix: add links                        |
| Know what Back costs                                   | Nothing says that Next runs `getServerSideProps` on each client navigation, including Back                                                                                   | The browser sends no API requests, but the server repeats its own                   | Simple fix: one sentence                     |
| Know which data wins                                   | "Newer" does not say newer by finish time                                                                                                                                    | See problem 1                                                                       | Fix with problem 1                           |

## Awkward parts

- **A failed query flickers.** The HTML shows "Reading unavailable", then the browser retries, so the user sees the error, "Loading reading", then the reading. Leaving failed entries out with `shouldDehydrateQuery` avoids the first step. The docs cover this. No change needed.
- **A failed prefetch is not logged in production.** From reading the source, RTK logs the original error only in development. An app has to log it in its own server code.
- **Signing out on a signed-in page sends two wasted requests.** `resetApiState` makes the mounted page refetch `/me` and `/saved`, and the second gets a 401. This is not specific to hydration.

## Where the app does not use hydration

- **The header on static pages** fetches the session in the browser, because a shared page must not contain a user.
- **A slow reading** is left out of the page after 1.5 seconds and fetched by the browser. Pages Router props cannot hold a pending query.
- **Shared freshness** comes from Next's `revalidate`. The hook's age limit only covers what one browser sees.
- **Redirects and 404s** use Next's own return values.

## Mistakes in the app or tests, now fixed

- Next's link prefetch built a page that a test expected to be missing.
- Overriding `Date.now` did not change `new Date()`, so the clock tests use Playwright's clock.
- A test for the name "Alice" matched a sign-in button.
