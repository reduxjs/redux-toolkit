# Expected behavior

Written before the app. Requests are counted from the server's log. "API requests" excludes the HTML page and static files.

## Rules for every flow

- If saved or startup data exists for a query, its loading text never appears, not even briefly.
- A refetch keeps the current data on screen.
- Older data never replaces newer data, on screen or in storage.
- Bad saved data never stops the app from starting.
- No uncaught errors, and no console errors except the browser's own message for a failed request.
- Data that was in storage stays there until it is replaced by newer data, expires, or the user signs out. A failed or unfinished request is not a reason to delete it.

## Settings the flows depend on

- Data older than 30 seconds is refetched when a component starts reading it. Newer data is not.
- Visible queries are refetched when the browser comes back online.
- Saved entries are kept for 30 days.
- The page contains the profile and two featured recipes (1 and 2), each with the time the server loaded it.
- The cache is saved in `localStorage`.

## Flows

| Flow                                                    | API requests                                                         | What the user sees                                                    | Storage afterwards                                                 |
| ------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| First visit, list                                       | 1: the recipe list. None for the profile.                            | Name at once; "Loading recipes" then the list                         | Profile, list, recipes 1 and 2                                     |
| Open a featured recipe                                  | 0                                                                    | The recipe at once                                                    | Same                                                               |
| Open recipe 3                                           | 1                                                                    | "Loading recipe" then the recipe                                      | Recipe 3 added                                                     |
| Reload online, data under 30 s old                      | 0                                                                    | Everything at once                                                    | Same entries                                                       |
| Reload online, data over 30 s old                       | 1 per visible saved query                                            | Old data at once, then new data, no loading text                      | New data and time                                                  |
| Reload offline                                          | 0 reach the server                                                   | Saved list and recipes, plus an offline note                          | Nothing removed                                                    |
| Reload offline a second time                            | 0 reach the server                                                   | The same as the first time                                            | Nothing removed                                                    |
| Reload while a refetch is running                       | 1 per load                                                           | Saved data both times                                                 | Nothing removed while the request runs                             |
| Open an unsaved recipe offline                          | 0 reach the server                                                   | "Not saved for offline use", not an endless loading text              | No entry for it                                                    |
| Back online                                             | 1 per visible query                                                  | Saved data, then new data; the note goes away                         | New data                                                           |
| Rename a recipe, reload                                 | 1 PATCH, then 1 refetch of the recipe and none of the unmounted list | New title after saving and at once after the reload                   | New title                                                          |
| Mark a favorite, reload                                 | 1 PATCH, then 1 refetch                                              | Mark appears at once; still there after the reload                    | New value                                                          |
| Favorite fails                                          | 1 PATCH                                                              | Mark appears, then goes back, with a message                          | Old value                                                          |
| Edit offline                                            | 0 reach the server                                                   | Message that it was not saved; title unchanged. Edits are not queued. | Old value                                                          |
| Meal plan (code-split) online                           | 1                                                                    | "Loading meal plan" then the plan                                     | Plan added                                                         |
| Reload on another page, then open the meal plan offline | 0 reach the server                                                   | The saved plan                                                        | The plan is still there, even if it was never opened in that visit |

### Startup data and saved data for the same recipe

- Startup data is newer: it is shown from the first render. No request.
- Saved data is newer: the saved copy is shown from the first render. No old title at any time.
- The result does not depend on which one is hydrated first.
- Hydrating the same startup data again after an edit changes nothing.

### Bad or old saved data

| Saved data                                                                            | Expected                                              |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Not JSON                                                                              | App starts normally. The bad value is replaced.       |
| JSON, but not a payload (`null`, `{}`, `[]`, `queries: "x"`, entries that are `null`) | Same                                                  |
| Wrong `version` or `reducerPath`                                                      | Ignored, with a warning in development                |
| Entry for an endpoint that was removed                                                | That entry is skipped, the others are restored        |
| Entry for an endpoint that is injected later                                          | Not lost. Available once the endpoint exists.         |
| Old recipe shape, new storage key                                                     | Ignored. Data is fetched.                             |
| Old recipe shape, same storage key                                                    | The page must not crash. The recipe is fetched again. |

### Two tabs

- A recipe opened in only one tab stays in storage after the other tab saves.
- After an edit in tab A, a later save in tab B does not put the old title back into storage.
- After signing out in tab A, tab B shows the sign-in page and does not write recipes back.

### Signing out

- Storage and the offline cache contain no recipe or profile text, including after a delayed save and while a request is still running.
- Reloading, online or offline, shows the sign-in page.
- Signing in as someone else never shows the first person's data.

### How long unread entries stay

- A saved recipe that nobody opens for an hour with the app open is still in storage and still works offline after a reload.
- A recipe that was opened and then left is also still there after an hour.
