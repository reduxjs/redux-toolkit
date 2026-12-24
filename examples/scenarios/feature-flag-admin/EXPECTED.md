# Expected behavior

Written before the app. The Playwright tests check these statements against production builds of both versions. "Old" means the plain `useQuery` version. "Suspense" means the migrated version. Unless a flow says otherwise, both versions must behave the same.

Request counts assume an empty cache, no retries and no StrictMode. "Skeleton" means the first-load placeholder for a screen or panel. "Dimmed" means the old content stays visible at reduced opacity with an "Updating" label.

The header (navigation, environment picker, "N of M enabled") stays visible in every flow. It reads the unfiltered flag list.

## 1. First load of the flag list

- 1 request: the flag list. The header count and the list share it.
- The user sees the header and a list skeleton, then rows.
- Must not happen: a second list request, or a blank page.

## 2. Change environment while the list is on screen

The environment is in a Redux slice.

- 1 request: the flag list for the new environment.
- The picker shows the new environment at once. The old rows stay, dimmed, with their toggles disabled, until the new rows replace them.
- Must not happen: the list replaced by a skeleton; a toggle that changes a flag in the environment the user just left.
- Changing back within the cache time: 0 requests, no skeleton.
- Two quick changes: 1 request per environment, and the last one chosen is what stays on screen.

## 3. Search

- Typing is debounced. 1 request for the final text.
- The input always shows what was typed. The old rows stay, dimmed.
- Clearing the search: 0 requests, because the unfiltered list is cached.
- Must not happen: a skeleton, or the input losing focus or text.

## 4. Open a flag

The page needs the flag, its targeting rules, the segment list and usage numbers. The rules need `rulesetId` from the flag. Segments and usage need only values the page already has.

- 4 requests: flag, segments, usage, rules. Each is sent once.
- Suspense: flag, segments and usage are sent together, before any response. Rules is sent after the flag responds. 2 round trips.
- Old: the page returns early while the flag loads, so segments and usage also wait for the flag. 2 round trips, but a slow segments or usage request starts late. This is the baseline problem the migration should fix.
- The user sees the page skeleton, then the flag with skeletons for panels still loading, then the panels.
- A slow usage panel must not hold back the flag or the rules.
- Going back and opening the same flag within the cache time: 0 requests, no skeleton.

## 5. Change environment while a flag is open

- 4 requests: flag, segments, usage, then rules, for the new environment.
- The old flag stays, dimmed, with editing disabled, until the new flag arrives.
- Must not happen: the page skeleton; a rules request that uses the old environment's `rulesetId` with the new environment.
- If the flag does not exist in the new environment: 1 flag request that returns 404, no rules request, and a "not found" message in place of the page. The header still works. Changing back shows the original flag with 0 flag requests and no extra click.

## 6. Toggle a flag

- The switch and the header count change at once, before the response.
- 1 PATCH, then 1 refetch of each cached query on screen that contains the flag. From the list: the list. From the flag page: the flag, and the unfiltered list the header reads.
- Must not happen: a skeleton, dimmed content that blocks further clicks, or the switch going back to the old value while the refetch runs.
- If the PATCH fails: the switch and the count go back, and a message appears. No refetch.

## 7. Toggle a second flag while the first toggle's refetch is running

- 2 PATCH requests. Both switches show their new value from the click onward.
- Must not happen: the second switch going back to its old value when the first refetch arrives, then forward again.

## 8. Edit the description

- Save shows the new text at once. 1 PATCH, then the refetches from flow 6. No skeleton. The form closes.

## 9. Audit log

- 1 request and a skeleton, then rows. Then 1 request per polling interval (2 seconds).
- A poll updates the rows in place, with a small "Updating" label. No skeleton.
- A failed poll keeps the rows and shows "Last update failed". The next successful poll clears the message.
- "Pause" stops polling. "Resume" starts it again. Neither shows a skeleton.
- Leaving the screen stops polling.
- Changing environment: old rows stay, dimmed, until the new ones arrive.

## 10. A request fails, and the user retries

- Usage panel: 1 failed request, then an error and a "Retry" button inside the panel. The flag and rules stay. One click sends 1 request, and the panel recovers.
- Flag: 1 failed request, then an error with "Retry" in place of the page. One click sends 1 flag request, and the page recovers.
- Flag list, first load: the same.
- Must not happen: a request repeating without a click, or a retry that needs two clicks.

## 11. Changing environment while the API is failing

- The new list request is sent once and fails. The list area shows an error with "Retry".
- Must not happen: repeated requests, or old rows staying dimmed forever.
- Changing back shows the old environment's rows with 0 requests and no extra click.

## 12. Console

- No errors or warnings in any flow where every request succeeds.
- In failure flows, only the browser's own "Failed to load resource" line and React's report of an error caught by a boundary.

## 13. Dev mode with StrictMode

- The same request counts as production for flows 1, 2, 4, 6 and 10.

## 14. Partly migrated app

- With some screens on Suspense and the rest on `useQuery`, a cache entry used by both kinds of component is requested once. A toggle updates both at the same time.

## Added after the app was built

- **Correction to flow 5:** 5 requests, not 4. The header also loads the new environment's flag list.
- **Flow 5, slow panel:** a slow usage panel must not hold back the new flag.
- **15. Recovery without pressing Retry:** after a failed first load, the audit log recovers on the next poll, and leaving any screen and coming back tries again. This is what the `useQuery` version does.
- **16. Rules panel retry:** if rules or segments fails, one click sends only the failed request. The old version has no error state here, so the test skips it.
