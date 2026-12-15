# Benchmarks

## Dispatch cost

Benchmarks for the per-dispatch cost of RTK and RTK Query (see #5497): `createAction.match`, `createSlice` reducers, the RTKQ middleware and reducers with 0/100/1000 cache entries, RTKQ actions that rewrite provided tags, and the listener middleware.

They use `vitest bench` with a separate config (`vitest.bench.config.mts`), so `pnpm test` does not run them.

### Running

The benchmarks import the **built** package from `dist`, with `NODE_ENV=production`. Vitest's module runner wraps every export of a transformed module in a getter, which would distort timings at this scale, so the config loads `dist` natively in Node. Rebuild after changing `src`:

```sh
cd packages/toolkit
pnpm build-only
pnpm bench
```

Run one group with `-t`, for example `pnpm bench -t listener`.

### Comparing two branches

Save results from one build under a label, then run another build with that label as the baseline. The baseline rows appear in the same tables, suffixed with `[label]`.

```sh
git switch master
pnpm build-only
BENCH_SAVE=master pnpm bench

git switch my-branch
pnpm build-only
BENCH_BASELINE=master pnpm bench
```

Results are written to `bench/results/<label>/`, which is gitignored. Absolute numbers vary between machines and runtimes, so only compare runs from the same machine.

## Type-checking cost

`types/compare.mts` measures how much work TypeScript does to type-check a few generated RTK Query apps against one or more builds of the package. Use it to check whether a change to the public types makes them cheaper or more expensive.

For each fixture and build, it writes a tsconfig whose `paths` point `@reduxjs/toolkit/*` at that build's `.d.mts` (or, for 2.x builds, `.d.ts`) files, runs `tsc --extendedDiagnostics`, and prints the type count, the instantiation count, and the check time.

```sh
cd packages/toolkit
pnpm build-only
pnpm bench:types --dist master=<path to a master checkout>/packages/toolkit/dist --dist head=dist
```

- `--dist name=path`: a build to measure, repeatable. The first one is the baseline for the `vs first` column. The default is `current=dist`. Each build needs its dependencies installed next to it, so point at a `dist` inside a checkout or worktree that has run `pnpm install`.
- `--fixture`: which fixtures to run, comma-separated or repeated. The default is all of them.
  - `app`: a base api plus two `injectEndpoints` apis using `enhanceEndpoints`, with 60 queries, 20 mutations and 3 infinite queries, and components that call each kind of hook.
  - `hooks:N`: one api with N entities, each with a query, a list query and a mutation, and every named hook read. The default is 67 entities (201 endpoints).
  - `micro:N`: one api with N plain query endpoints. The default is 100. Comparing two sizes gives the cost per endpoint.
- `--runs N`: run `tsc` N times and report the median check time. The default is 1.

Type and instantiation counts are deterministic, so a difference of any size is real. Check time varies with machine load, so only trust large differences, from several runs on a quiet machine.

The generated fixtures and tsconfigs go to `node_modules/.cache/rtk-type-bench/`. To profile one, run `tsc -p <that folder>/<fixture>/tsconfig.<build>.json --generateTrace <dir>`.
