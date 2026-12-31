# Expected behavior

Written before the app code. Counts are API requests with an empty cache, no automatic retries, and no StrictMode, unless a flow says otherwise.

"Skeleton" means a Suspense fallback. "Pending" means the old content is still on screen and marked as out of date.

## 1. Open the list (`/`)

- Requests: 1 (first page of builds). Nothing is requested for a build that is not selected.
- User sees: filter bar at once, list skeleton, then rows.

## 2. Open a link to a build (`/builds/:id?status=failed`)

- Requests: 3 (builds, build, test results). All three are sent before any response arrives.
- User sees: list skeleton and build skeleton, then each part as its own response arrives. The build header appears while the slow test results still show their own skeleton.
- Must not happen: test results starting only after the build has loaded.

## 3. Scroll the list

- Requests: 1 per page, each page once.
- User sees: existing rows stay, new rows appear below.
- Must not happen: list skeleton, lost scroll position, or the same page requested twice.
- A failed page keeps the loaded rows and shows "Load more failed" with a retry.

## 4. Change a filter

- Requests: 1 for the new filter. The open build is not requested again.
- User sees: the control and the URL change at once. The old rows stay and are marked pending, then the new rows replace them.
- Must not happen: list skeleton, or the control showing its old value while the request runs.

## 5. Change filters quickly

- Requests: at most 1 per distinct filter. There is no debounce.
- User sees: old rows until the last filter's rows arrive.
- Must not happen: ending on an earlier filter's rows because its response came last.

## 6. Back and forward through filters

- Requests: 0 for filters loaded in the last 60 seconds.
- User sees: URL, control and rows all match.
- If the entry was never loaded, the old rows stay and are marked pending, as in flow 4.
- Must not happen: list skeleton.

## 7. A filter request fails

- Requests: exactly 1, then nothing until the user acts.
- User sees: an error with "Try again" in the list area. The filter bar and the open build still work.
- "Try again": 1 click, 1 request, then rows.
- Choosing another filter from the error also recovers.

## 8. Select a build

- Requests: 2 in parallel (build, test results).
- User sees: the row is highlighted and the pane shows a skeleton at once, so the old build cannot be mistaken for the new one. Then the header, then the test results.
- Going back to a build loaded in the last 60 seconds: 0 requests, no skeleton.
- Clicking three rows quickly ends on the third.
- Must not happen: list skeleton or a list request.

## 9. Select a build that no longer exists

- Requests: 1 for the build, 1 for its test results. Neither repeats.
- User sees: "This build no longer exists" in the pane, with no retry button. The list stays.
- Selecting another build afterwards shows that build.

## 10. A build request fails, then recovers

- Requests: 1, then 1 more after "Try again".
- User sees: error in the pane, skeleton, then the build.

## 11. Test results fail

- Requests: 1, then 1 more after "Try again".
- User sees: the error only in the test results panel. The build header stays.

## 12. Build log dialog

- Nothing is requested until the user hovers over, focuses or clicks "View log".
- Hover, wait, click: 1 request in total. The dialog opens with the log and no skeleton.
- Hover, then click while it loads: 1 request in total.
- Click without hover: 1 request. The dialog opens at once with a skeleton.
- Close and reopen within 30 seconds: 0 requests.
- A failed request shows an error inside the dialog. "Try again" sends 1 request. The page behind is unaffected.

## 13. Rerun a build

- Requests: 1 POST. Then 1 GET for the build, 1 for test results, and 1 for each loaded page of the current list. Other filters are not requested.
- User sees: the button is disabled while the POST runs. Status changes in the header and in the list row, in place.
- Must not happen: any skeleton.
- If the build refetch fails, the old build stays on screen with a note that the refresh failed.

## 14. Development mode with StrictMode

- Same request counts as the production build for flows 2, 4, 7, 8, 9, 12 and 13.

## Every flow

- No console errors, except the browser's own message for a failed HTTP request and React's report of an error that a boundary caught.
