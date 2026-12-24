# Recipe book

A client-rendered React app that saves its RTK Query cache with `api.util.dehydrate` and restores it with `api.util.hydrate`. The page also contains startup data written by hand by a small server that does not use React.

- `EXPECTED.md`: what each flow should do, written before the app
- `FINDINGS.md`: what happened
- `src/persistCache.ts`: saving and restoring
- `src/hydrateFromPage.ts`: startup data
- `server/`: page template, mock API and service worker
- `lab/`: small experiments, and the two alternatives the app is compared with

## Run

`@reduxjs/toolkit` is installed from `.scenario-artifacts/reduxjs-toolkit-2.17.0.tgz` in the repo root. It has the same version number as the published 2.17.0, which does not have `api.util.hydrate`.

```sh
pnpm install --ignore-workspace
pnpm --ignore-workspace exec playwright install chromium

pnpm --ignore-workspace typecheck
pnpm --ignore-workspace build
pnpm --ignore-workspace start   # http://localhost:4360
pnpm --ignore-workspace test    # starts its own server on port 4360
```

One test is expected to fail: `saved data from an older app version`. `FINDINGS.md` explains it.

## Compare the ways to save

In Bash:

```sh
pnpm --ignore-workspace build:docs
APP_DIST=dist-docs pnpm --ignore-workspace test            # 9 fail

pnpm --ignore-workspace build:redux-persist
APP_DIST=dist-redux-persist pnpm --ignore-workspace test   # 8 fail
```

## Experiments

```sh
pnpm --ignore-workspace build:lab
pnpm --ignore-workspace test:lab    # ports 4361 and 4362
```
