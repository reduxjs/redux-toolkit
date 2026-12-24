# RTK ecosystem CI (local prototype)

Runs real downstream apps against one Redux Toolkit version or tarball and reports which steps fail.
The layout follows vite-ecosystem-ci: one recipe per app, pinned to a commit.

## Run it

Needs `bun`, `git`, `npm` and Git Bash (on Windows). Node, pnpm, Yarn and npm for the apps are installed into the work folder at pinned majors.

```bash
bun run.ts 2.17.0                                  # published version, every app
bun run.ts ../path/to/reduxjs-toolkit.tgz          # local tarball, every app
bun run.ts 2.17.0 --runs 3 --label baseline        # stability check
bun run.ts ./rtk.tgz --apps flipt,koku-ui --steps typecheck
bun run.ts ./rtk.tgz --swap                        # reuse existing installs, only replace RTK's files
```

| Option                                 | Meaning                                                                                                        |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--label x`                            | Name of the results folder. Defaults to the version or file name.                                              |
| `--apps a,b`                           | Only these apps. Writes `summary-partial.md` instead of `summary.md`.                                          |
| `--runs n`                             | Repeat each app n times, with a clean checkout and install each time.                                          |
| `--steps`                              | Any of `build,typecheck,test`.                                                                                 |
| `--with react=19.2.7,react-dom=19.2.7` | Override other packages too.                                                                                   |
| `--swap`                               | Skip install. Needs the same dependencies as the installed tarball. Rejects options that edit the checkout.    |
| `--rename-extra-reducers`              | Rename `extraReducers` to `respondTo` in app source before running, to see what else 3.0 breaks.               |
| `--app-changes v3-changes.ts`          | Apply per-app source edits after checkout. `v3-changes.ts` holds what each app needs on 3.0 beyond the rename. |
| `--work dir`                           | Clones, installs and logs. Defaults to `$ECOSYSTEM_CI_WORK`, then a temp folder.                               |
| `--clean`                              | Delete each app's folder when it finishes.                                                                     |
| `--timeout minutes`                    | Per step. Default 20.                                                                                          |
| `--list`                               | Print the apps and commits.                                                                                    |

Exit code is 1 if any step failed.

## What a run does

For each app: fetch the pinned commit, point every RTK dependency and override at the tarball, install, check that every installed copy of RTK has the tarball's exact `dist` contents, then run build, typecheck and test. Later steps still run when an earlier one fails.

App code runs with a short list of environment variables and its own home folder, so tokens and `~/.npmrc` are not visible to it.

## Known problem

On Windows, Headlamp cannot repeat: after a full run, `rspack.win32-x64-msvc.node` stays locked and run 2 fails at install with EPERM. Use `--runs 1` for it and start the runner again later. `--swap` runs are not affected.

## Files

- `recipes.ts`: the apps. `types.ts` describes the fields.
- `setup/`: files an app needs that its normal build generates with another toolchain.
- `break.ts`: makes deliberately broken tarballs. `bun break.ts <rtk-2.17.0.tgz> <outdir>`
- `v3-changes.ts`: the edits the apps need on RTK 3.0. Each edit fails loudly if the app's source no longer matches.
- `coverage.ts`: counts which RTK APIs each cloned app uses. `bun coverage.ts --work <dir>`
- `results/<label>/`: one JSON file per app and run, plus the summary table. Ignored by git. Full logs are in `<work>/logs/<label>/`.

## Adding an app

Add a recipe, run it with `--runs 3` on the latest published RTK, and keep it only if every step passes every time. Drop it otherwise.
