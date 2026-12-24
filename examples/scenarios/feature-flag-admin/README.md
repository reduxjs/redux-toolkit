# Feature flag admin

A small client-only app that compares plain RTK Query hooks with the Suspense hooks. The same screens exist in `src/query/` and `src/suspense/`, and the build mode picks which ones run.

| Mode       | Screens on Suspense                |
| ---------- | ---------------------------------- |
| `query`    | none                               |
| `mixed`    | flag page (the recommended result) |
| `suspense` | flag page, flag list, audit log    |

- [EXPECTED.md](./EXPECTED.md): what each flow should do, mostly written before the app
- [FINDINGS.md](./FINDINGS.md): problems found, and migration notes for each screen

## Run

```bash
pnpm install --ignore-workspace

pnpm dev:query      # http://localhost:4320
pnpm dev:suspense   # http://localhost:4321
pnpm dev:mixed      # http://localhost:4322
```

RTK is installed from the packed build in `.scenario-artifacts/` at the repo root. A mock API runs inside the Vite server. The usage panel fails at random 40% of the time in dev so that Retry can be tried by hand.

## Test

```bash
pnpm typecheck
pnpm build
pnpm test
pnpm test --project=suspense
```

The tests run against the production builds, so build first. The StrictMode tests start their own dev servers. Tests use ports 4320 to 4325, so stop the dev servers first.

### Tests that fail on purpose

Nine results fail, each for a reason explained in FINDINGS.md:

- Flow 7 in `query`, `mixed` and `suspense`: overlapping optimistic updates.
- Three flow 15 tests in `suspense`: no automatic recovery after a failed first load.
- Three tests in `repro`: two for the repeated `useStartQuery` request, one for `startTransition` around a Redux dispatch.
