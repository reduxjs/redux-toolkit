# CI build review

A small client-only app that uses RTK Query's Suspense APIs: a filtered, infinitely scrolling build list, a detail pane with a slow panel, a log dialog that loads on hover, and a "Rerun build" mutation.

- `EXPECTED.md`: requests and screen states expected for each flow, written before the app
- `FINDINGS.md`: problems found in the APIs and docs

RTK comes from a local tarball, `.scenario-artifacts/reduxjs-toolkit-2.17.0.tgz` at the repo root. It has the same version number as the published 2.17.0, which does not have these APIs.

## Commands

```sh
pnpm install --ignore-workspace
pnpm exec playwright install chromium-headless-shell

pnpm typecheck
pnpm build
pnpm test
```

Run `pnpm build` before `pnpm test`. The tests start and stop their own servers on ports 4310 and 4311.

6 tests in `tests/repro.spec.ts` fail on purpose. They show the double request described in `FINDINGS.md`.

To use the app by hand:

- Production build: `pnpm build`, then `pnpm server`, and open http://localhost:4310
- Development: `pnpm server` in one terminal and `pnpm dev` in another, and open http://localhost:4311

`b-1003` is a deleted build. Open `/builds/b-1003` to see its error.

## Mock server controls

`POST /__control` changes delays and failures. `GET /__log` lists the API requests received.

```sh
curl -X POST localhost:4310/__control -d '{"rules":[{"match":"/tests$","delay":3000,"status":500,"times":1}]}'
curl -X POST localhost:4310/__control -d '{"reset":true}'
```
