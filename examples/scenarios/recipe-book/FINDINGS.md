# Findings

The app was written from the docs and types only. The RTK Query source was read after the first version ran, to explain results.

## Result

Saving the `dehydrate()` output is good advice for the format, but the recipe in `hydration.mdx` is not safe to copy for offline use. It replaces the whole saved copy with whatever `dehydrate()` returns, and `dehydrate()` leaves out data the store still has. One offline visit deletes the recipe the user was reading.

The same 32 browser tests against three builds of the same app:

| How the cache is saved                               | Passed | Failed | Code (without blank and comment lines)                          | Main JS, gzip |
| ---------------------------------------------------- | ------ | ------ | --------------------------------------------------------------- | ------------- |
| Docs recipe, default lifetimes (`lab/docsRecipe.ts`) | 23     | 9      | 39 lines                                                        | 106.6 kB      |
| Merged into what is saved (`src/persistCache.ts`)    | 31     | 1      | 85 lines                                                        | 106.9 kB      |
| Raw slice with redux-persist (`lab/reduxPersist/`)   | 24     | 8      | about 38 lines, plus `PersistGate` and `extractRehydrationInfo` | 109.6 kB      |

The docs recipe and redux-persist builds use the default `keepUnusedDataFor`. The app uses `Infinity`.

## Why each test fails

| Test                                                     | Docs recipe | App    | redux-persist | Cause                                                                                                                                                |
| -------------------------------------------------------- | ----------- | ------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reload offline twice                                     | fails       | passes | passes        | `dehydrate` limit, see "Failed refetch"                                                                                                              |
| Reload while a refetch is running                        | fails       | passes | fails         | `dehydrate` limit, see "Running refetch". The older `extractRehydrationInfo` path does not restore pending entries either.                           |
| Rename, then reload immediately                          | fails       | passes | passes        | Docs: the recipe saves up to a second later and not when the page closes                                                                             |
| Meal plan (code-split) after a visit that never opens it | fails       | passes | passes        | Docs: the first save drops entries whose endpoint is not loaded yet                                                                                  |
| Older recipe shape                                       | fails       | fails  | fails         | The first two show the right page, but RTK Query logs a `SchemaError`. redux-persist restores the bad data without checking it and the page crashes. |
| Two tabs: remove each other's recipes                    | fails       | passes | fails         | Docs: each tab replaces the whole saved copy                                                                                                         |
| Two tabs: old title saved over an edit                   | fails       | passes | fails         | Same                                                                                                                                                 |
| Two tabs: sign out in one                                | fails       | passes | fails         | Docs: nothing tells the other tab                                                                                                                    |
| Unread and closed recipes after an hour                  | fails       | passes | fails         | Cache lifetime, see question 2                                                                                                                       |
| Saved data is `{}` or `[]`                               | passes      | passes | fails         | redux-persist: "Cannot convert undefined or null to object", and the page stays empty                                                                |

The other bad-data tests write text in the `dehydrate` format, so they say little about redux-persist.

## The five questions

### 1. When should the app save, and how?

One second after a change, and on `pagehide`. Merge into what is already saved instead of replacing it. Keep an entry until newer data, its age limit, or signing out removes it.

- The merged version is 85 lines, against 39 for the docs recipe. The extra lines are the merge, the checks on saved data, the user check and the `storage` event.
- While a refetch runs, `dehydrate()` returns nothing for that query, so a save that replaces everything deletes it.
- One `dehydrate`, stringify, parse and write took a median of 0.6 ms for 50 recipes of 2 kB, 8 ms for 500 and 29 ms for 2000 (4.3 MB), on a desktop.
- The app uses `localStorage` because it can be read before the first render, so saved data needs no loading state, and its `storage` event reaches the other tabs. A larger cache needs IndexedDB, which must be awaited before rendering.

Costs of merging:

- The app has to check `version` and `reducerPath` itself.
- The payload has no cache key, so the app builds one from the endpoint name and argument.
- A query that is invalidated while nothing reads it is removed from the store but stays in storage. Mutations must therefore update such queries. `renameRecipe` and `setFavorite` write the list with `upsertQueryEntries`.

### 2. How long do restored entries stay if nothing uses them?

| Setting                            | Still there after | Gone after  |
| ---------------------------------- | ----------------- | ----------- |
| Defaults (`keepUnusedDataFor: 60`) | 59 s              | 61 s        |
| `retainFor: 600`, as in the docs   | 599 s             | 601 s       |
| `retainFor` of 40 days             | 24 days           | 25 days     |
| `retainFor: Infinity`              | 60 days           | not removed |

These were run with a fake clock. The same times apply to an entry that was read once and closed.

Yes, this loses recipes. With the docs recipe, an hour with the app open leaves only the profile and the list in storage. `retainFor` covers restored entries only. Recipes fetched in this visit follow `keepUnusedDataFor`, so the app sets both to `Infinity`.

### 3. Startup data without a timestamp

- It replaces newer saved data, whichever is hydrated first.
- Hydrating it again after an edit replaces the edit.
- In the app, a reload of an old page showed the old title, saved it over the edit, and made no request, because the old data counts as just loaded.
- With `fulfilledTimeStamp` set, newer data and edits stay in every case.

The docs warn about this clearly. The backend must send the time it loaded the data, not the time it sent the page.

### 4. Bad payloads

`hydrate` never threw. "Message" is what the console shows.

| Payload                                                      | Result                                                                    | Development                  | Production    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------- | ------------- |
| Wrong version, wrong `reducerPath`, no payload, no `queries` | Nothing hydrated                                                          | Clear warning                | None          |
| Unknown endpoint, `null` entry, no `data`                    | Entry skipped, others kept                                                | Clear warning                | None          |
| Endpoint injected later                                      | Entry skipped. Injecting does not bring it back; a second `hydrate` does. | The unknown endpoint warning | None          |
| Wrong shape, no `responseSchema`                             | Accepted. The component gets the bad data.                                | None                         | None          |
| Wrong shape, with `responseSchema`                           | Entry becomes `pending`, then `rejected`                                  | `SchemaError`                | `SchemaError` |
| Wrong argument type (`"1"`, not `1`)                         | Stored under another key and never read                                   | None                         | None          |

The unknown endpoint warning does not say that the endpoint might be injected later.

### 5. Compared with the raw slice and redux-persist

Better: size (about 3 kB gzip less), no wait before the first render, no crash on `{}` or `[]`, `responseSchema` is applied, and entries have timestamps to compare.

Worse, with the docs recipe as written: redux-persist keeps data after a failed refetch, saves an edit immediately, and keeps entries for endpoints that are not loaded yet.

With merging, `dehydrate()` is better in every flow tested here, for about twice the code of either alternative.

## RTK Query problems

### Failed refetch: the time of the last good data is lost

- **Trigger:** any app that saves its cache, is opened offline, and refetches old data. Common for offline use.
- **What happens:** the store has `status: 'rejected'`, the good `data` and its `fulfilledTimeStamp`. `dehydrate` writes the data and the error but not the time. The docs recipe keeps only fulfilled entries, so the next save deletes it.
- **Repro:** `good data, then a refetch that fails` in `lab/lab.spec.ts`.
- **Recommendation:** fix. Write `fulfilledTimeStamp` for rejected entries that have data, so an app can save and expire them.

### Running refetch: the last good data is left out

- **Trigger:** a save that happens during a refetch on a slow connection, followed by a reload. Fairly common with poor wifi.
- **What happens:** the store has `status: 'pending'` and the good data. `dehydrate` leaves the query out. `includePending` writes a promise, which becomes `{}` in JSON, and not the data. No option writes the data.
- **Repro:** `good data, then a refetch that hangs` in `lab/lab.spec.ts`.
- **Recommendation:** fix together with the one above. Merging in the app works around both.

### Invalid saved data logs an error in production

- **Trigger:** a new app version with a changed `responseSchema` and the same storage key. Occasional.
- **What happens:** the recipe is fetched again and the page is right, but the console, and any error reporting that reads it, gets a `SchemaError`. This is the one failing test for the app. It is kept because `EXPECTED.md` asks for no console errors.
- **Recommendation:** a sentence in the docs. Changing the storage key avoids it.

### Invalid newer data marks a good entry as failed

- **Trigger:** newer data that fails the schema arrives for a query that already has good data, for example from another tab running a newer version. Rare.
- **What happens:** the good data stays but the query becomes `rejected`, and no request is made.
- **Recommendation:** skip.

## Docs problems

| What I was trying to do                  | What the docs say                                                                                     | What turned out to be right                                                                                | How likely                          | Recommendation                   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------- |
| Decide which entries to save             | Save fulfilled entries and replace the saved copy                                                     | This deletes data after a failed or during a running refetch                                               | Common offline                      | Fix                              |
| Save an edit before the page closes      | Nothing                                                                                               | Also save on `pagehide`                                                                                    | Common                              | Fix, about one line              |
| Restore a code-split endpoint            | Hydrate again after loading it                                                                        | The first save has already removed the entry from storage                                                  | Common in apps that split endpoints | Fix, or say so                   |
| Keep recipes for weeks                   | `retainFor`, with a 10 minute example                                                                 | `Infinity` works, longer finite values stop at about 24.8 days, and `keepUnusedDataFor` must be raised too | Common offline                      | Fix, a sentence or two           |
| Use two tabs                             | Nothing                                                                                               | The tabs overwrite each other, and signing out in one does not affect the other                            | Common                              | Simple fix only: state the limit |
| Choose a way to persist                  | The persistence page teaches the raw slice with redux-persist and does not link to the hydration page | The two pages give different advice                                                                        | Everyone who starts on that page    | Fix                              |
| Know what a failed `responseSchema` does | That hydrated data is validated                                                                       | The entry becomes `rejected` and an error is logged                                                        | Occasional                          | A sentence                       |
| Know if a rejected entry can have data   | Nothing                                                                                               | It can, without a time                                                                                     | Occasional                          | A sentence                       |

## Awkward parts

- Two calls, `retainFor` and `keepUnusedDataFor`, are needed for one idea: keep this for offline use.
- Invalidating a query nobody reads removes it, which is wrong for an offline copy. Writing the new list by hand took about 30 lines.
- A code-split page has to call `restoreCache` after its import.

## Where the app does not follow the docs recipe

- It merges into storage instead of replacing the saved copy, for the reasons above.
- It hydrates the page's data first, then the saved data. Timestamps decide the winner, so the order does not matter.
- It writes the list with `upsertQueryEntries` instead of invalidating it.

## Not checked

- Only Chromium was run, not Firefox, Safari or a real phone.
- Storage that is full or blocked, and IndexedDB.
- Two tabs saving at the same moment. Reading, merging and writing is not locked.
