# Expected behavior

Written before the app. "Server" means a request the Next server sends to the weather API. "Browser" means a request the page's own JavaScript sends to it. Requests between the browser and Next (HTML, `_next/data`) are counted separately where they matter.

## Rules for every page

- No React hydration error, uncaught exception or console error, except the browser's own network message for a request that the test makes fail.
- Data that is in the first HTML is not requested again by the browser on load, unless it is older than the page's age limit.
- The first HTML never contains another user's data, or details of a server error.

## Pages

| Page                  | How it is built                      | Queries                                                                                                                |
| --------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `/` station list      | `getServerSideProps`                 | stations slice: `getStations` (no argument). accounts slice: `getSession` (no argument), and `getSaved` when signed in |
| `/stations/[id]`      | `getStaticProps`, revalidated hourly | stations slice: `getStation(id)`. The header's session is not in the static page                                       |
| `/stations/[id]/live` | `getServerSideProps`                 | stations slice: `getStation(id)`, `getReading(id)` with polling. accounts slice: `getSession`                          |
| `/saved`              | `getServerSideProps`, signed in only | accounts slice: `getSession`, `getSaved`. stations slice: `getStations`                                                |
| `/sign-in`            | no data                              | session from the browser                                                                                               |

## 1. Open the station list

- Server: 1 `/stations`, 1 `/me`. Browser: 0.
- First HTML: every station name, and "Not signed in".
- When signed in: also 1 server `/saved`, the user's name is in the HTML, and still 0 browser requests. This shows that both slices hydrate.

## 2. Open a static station page whose data is three hours old

- Server at build: 1 `/stations/:id` per page. Server at request time: 0.
- First HTML: the notice from build time. No user name, even when the request has a session cookie.
- Browser: 1 `/stations/:id`, and 1 `/me` for the header.
- User sees: the old notice at once, then the new one. The loading text never appears.
- Must not happen: old notice stays, blank or loading state, hydration error.

### The same page with no age limit (experiment)

- Browser: 0 `/stations/:id`. The old notice stays.

### Data younger than the age limit

- Browser: 0 `/stations/:id`.

## 3. A static page is rebuilt while the API is failing

- Next keeps serving the last good page.
- Must not happen: an error page is stored and served to everyone.

## 4. Saved stations of two users

- Server: 1 `/me`, 1 `/saved`, 1 `/stations`. Browser: 0.
- First HTML: this user's name and notes only.
- Many simultaneous requests for two users: no response contains the other user's name or notes.
- Response is marked `private` and `no-store`, for the HTML and for `_next/data`.
- Signed out: redirect to `/sign-in`, with no saved data in the response.
- Sign out and sign in as someone else without a reload: the first user's name and notes never appear after sign-out.

## 5. Live readings

- Server: 1 `/readings/:id`. Browser on load: 0.
- First HTML: the first reading.
- After hydration: 1 browser request per interval, starting about one interval after load. The value changes with no loading state.
- Leaving the page stops the polling.
- The server never polls.

## 6. Slow readings service

- The server waits at most 1.5 seconds, then sends the page without the reading.
- First HTML: the station name and "Loading reading".
- Browser: 1 `/readings/:id`, then the reading appears.

## 7. Client navigation, then Back

List, then station, then Back:

- Station page: browser 0 or 1 `/stations/:id`, depending on age. No loading state, because the static data arrives with the navigation.
- Back: browser 0 API requests. Next runs `getServerSideProps` again, so the server repeats its requests. That is how Next works, not a hydration problem.
- Static station, wait for the update, go elsewhere, then Back: the updated notice is shown the whole time. The old notice from the static page must not appear, even for one frame.

## 8. Newer browser data against a new server payload

- Save a station, then go to `/saved`: the new station is there.
- Save a station while a slow navigation to `/saved` is in progress: the new station should be there at the end.
- Browser clock two minutes behind the server: Back must not bring back the old notice.

## 9. A station whose reading fails on the server

- Server: 1 `/readings/:id`, status 503.
- First HTML: the station name and "Reading unavailable". Not the API's internal error text.
- Browser: 1 automatic request on load. If it works, the reading replaces the error.
- If it fails too, the error stays, and "Try again" sends 1 request. When that works, the reading appears.
- Must not happen: hydration error, missing page, endless loading text, or repeated requests without a pause.
