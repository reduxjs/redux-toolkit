# Shop

A small TanStack Start shop that uses RTK Query's hydration and Suspense APIs together. It exists to
find problems in those APIs. Read `FINDINGS.md` for the results and `EXPECTED.md` for what each flow
should do.

It has its own lockfile and installs Redux Toolkit from a local tarball in
`../../../.scenario-artifacts/`.

```sh
pnpm install --ignore-workspace
pnpm exec playwright install chromium

pnpm typecheck
pnpm build        # the app with src/connectRtkQuery.ts
pnpm build:docs   # the same app with only the setup from the docs
pnpm test         # needs both builds, starts and stops its own servers
```

To use the app by hand, run `pnpm api` in one terminal and `pnpm dev` in another.

Ports: 4340 app, 4341 mock API, 4342 app with the docs setup, 4343 test proxy.

One test is marked as an expected failure. It shows a problem in RTK Query, described under "Late
store notifications on the server" in `FINDINGS.md`.

## Where to look

- `src/connectRtkQuery.ts`: everything that connects RTK Query to TanStack Start
- `src/store/api.ts`: the endpoints, including live stock
- `src/routes/product.$productId.tsx`: awaited data, streamed data and retries
- `api/server.ts`: the mock API, with delays, failures and a request log
