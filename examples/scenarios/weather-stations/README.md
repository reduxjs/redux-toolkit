# Weather stations

A small Next Pages Router app that uses RTK Query's `dehydrate` and `hydrate`. It exists to test them in a real browser.

- `EXPECTED.md`: what each flow should do, written before the code
- `FINDINGS.md`: what went wrong, and what the docs were missing

## Run it

It installs RTK from `.scenario-artifacts/` at the repo root and is not part of the repo's workspace.

```sh
pnpm install --ignore-workspace
pnpm --ignore-workspace exec playwright install chromium

pnpm --ignore-workspace api      # weather API on port 4350, in its own terminal
pnpm --ignore-workspace dev      # app on http://localhost:4351
```

For a production build, start the API first, because the build reads from it. Then run `build` and `start`.

## Check it

Stop your own servers first. The tests start theirs on ports 4350 to 4352.

```sh
pnpm --ignore-workspace typecheck
pnpm --ignore-workspace test       # production build
pnpm --ignore-workspace test:dev   # what Next rejects, and React's development warnings
pnpm --ignore-workspace repro      # which data wins, without Next
```

Two production tests fail on purpose. They show older server data replacing newer browser data, and `FINDINGS.md` explains them.

## Where to look

| Path                                    | What it shows                                    |
| --------------------------------------- | ------------------------------------------------ |
| `src/pages/_app.tsx`, `src/payloads.ts` | Hydrating two APIs                               |
| `src/pages/index.tsx`                   | Station list from `getServerSideProps`           |
| `src/pages/stations/[id]/index.tsx`     | Static page that shows old data, then updates    |
| `src/pages/stations/[id]/live.tsx`      | Polling, a slow request and a failed request     |
| `src/pages/saved.tsx`                   | One user's private data                          |
| `src/pages/experiments/`                | Pages that exist only for the tests              |
| `mock-api/server.ts`                    | The API, with a request log, delays and failures |
