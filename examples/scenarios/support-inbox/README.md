# Support inbox

A Next App Router app that uses RTK Query hydration and the Suspense hooks together. It exists to test
them in a real framework. `EXPECTED.md` says what each flow should do, and `FINDINGS.md` says what happened.

| Port | Server                                                      |
| ---- | ----------------------------------------------------------- |
| 4330 | mock API, which logs every request and can delay or fail it |
| 4331 | production build                                            |
| 4332 | development server                                          |

## Install

RTK comes from `../../../.scenario-artifacts/reduxjs-toolkit-2.17.0.tgz`, not from npm. The app is not part of
the repo's pnpm workspace.

```sh
pnpm install --ignore-workspace
pnpm exec playwright install chromium
```

## Test

Playwright starts and stops all three servers. Build first, because it tests the production build.

```sh
pnpm typecheck
pnpm build
pnpm test --project=production
pnpm test --project=development
node repro/start-query-failed-entry.ts
```

Five production tests and two development tests fail. `FINDINGS.md` explains each one.

## Run by hand

Run `pnpm api` in one terminal and `pnpm dev` in another, then open http://localhost:4332.

- `/` and `/tickets/1`: the app
- `/lab/query`, `/lab/start`, `/lab/suspense` with `?key=a&state=pending`: one streamed entry, read by one kind of hook
- `/lab/server-import/react`: the API file used in a Server Component
