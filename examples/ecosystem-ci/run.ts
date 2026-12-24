#!/usr/bin/env bun
/**
 * Runs downstream apps against one Redux Toolkit version or tarball.
 * See README.md for usage.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, delimiter, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { recipes } from './recipes'
import type {
  AppChanges,
  Recipe,
  RunResult,
  StepName,
  StepResult,
} from './types'

const RTK = '@reduxjs/toolkit'
const HERE = import.meta.dir
const IS_WINDOWS = process.platform === 'win32'
const TOOLS = {
  node: '24',
  npm: '11',
  pnpm10: '10',
  pnpm11: '11',
  yarn: '1.22.22',
}

const { values: args, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    label: { type: 'string' },
    apps: { type: 'string' },
    runs: { type: 'string', default: '1' },
    steps: { type: 'string', default: 'build,typecheck,test' },
    with: { type: 'string' },
    swap: { type: 'boolean', default: false },
    'rename-extra-reducers': { type: 'boolean', default: false },
    'app-changes': { type: 'string' },
    clean: { type: 'boolean', default: false },
    work: { type: 'string' },
    timeout: { type: 'string', default: '20' },
    list: { type: 'boolean', default: false },
  },
})

function fail(message: string): never {
  console.error(message)
  process.exit(2)
}

function slash(p: string) {
  return p.replaceAll('\\', '/')
}

if (args.list) {
  for (const r of recipes)
    console.log(`${r.name}\t${r.repo}@${r.commit.slice(0, 10)}`)
  process.exit(0)
}
if (args.swap) {
  const ignored = (
    ['with', 'rename-extra-reducers', 'app-changes'] as const
  ).filter((name) => args[name])
  if (ignored.length)
    fail(
      `--swap reuses the existing checkout, so it can't be combined with ${ignored.map((name) => `--${name}`).join(', ')}`,
    )
}
const target =
  positionals[0] ??
  fail('Usage: bun run.ts <rtk-version | path/to/rtk.tgz> [options]')

const WORK = slash(
  resolve(
    args.work ??
      process.env.ECOSYSTEM_CI_WORK ??
      join(tmpdir(), 'rtk-ecosystem-ci'),
  ),
)
const label = args.label ?? basename(target).replace(/\.tgz$/, '')
const timeoutMs = Number(args.timeout) * 60_000
const wantedSteps = new Set(args.steps!.split(','))
const extraOverrides = Object.fromEntries(
  (args.with ?? '')
    .split(',')
    .filter(Boolean)
    .map((pair) => {
      const at = pair.lastIndexOf('=')
      return [pair.slice(0, at), pair.slice(at + 1)]
    }),
)

const appChanges: AppChanges = args['app-changes']
  ? (await import(resolve(args['app-changes']))).changes
  : {}

const HOME = `${WORK}/home`

const PASSED_THROUGH = [
  'SystemRoot',
  'SYSTEMROOT',
  'windir',
  'ComSpec',
  'PATHEXT',
  'SystemDrive',
  'ProgramFiles',
  'ProgramData',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'OS',
  'LANG',
  'TERM',
]

/** Only the variables above reach downstream code, so tokens in the caller's shell do not. */
function childEnv(
  extra: Record<string, string> = {},
  binDirs: string[] = [],
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of PASSED_THROUGH) {
    const value = process.env[key]
    if (value) env[key] = value
  }
  return {
    ...env,
    PATH: [...binDirs, process.env.PATH ?? process.env.Path ?? ''].join(
      delimiter,
    ),
    HOME,
    USERPROFILE: HOME,
    APPDATA: `${HOME}/AppData/Roaming`,
    LOCALAPPDATA: `${HOME}/AppData/Local`,
    TEMP: `${WORK}/tmp`,
    TMP: `${WORK}/tmp`,
    TMPDIR: `${WORK}/tmp`,
    CI: 'true',
    ECOSYSTEM_CI: 'true',
    ECOSYSTEM_CI_DIR: import.meta.dir.replaceAll('\\', '/'),
    // Hosted CI machines run in UTC, and some apps have date tests that only pass there.
    TZ: 'UTC',
    HUSKY: '0',
    NO_COLOR: '1',
    DO_NOT_TRACK: '1',
    TURBO_TELEMETRY_DISABLED: '1',
    NEXT_TELEMETRY_DISABLED: '1',
    STORYBOOK_DISABLE_TELEMETRY: '1',
    COREPACK_ENABLE_STRICT: '0',
    GIT_TERMINAL_PROMPT: '0',
    NODE_OPTIONS: '--max-old-space-size=6144',
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
    PUPPETEER_SKIP_DOWNLOAD: '1',
    CYPRESS_INSTALL_BINARY: '0',
    SENTRYCLI_SKIP_DOWNLOAD: '1',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_engine_strict: 'false',
    npm_config_manage_package_manager_versions: 'false',
    pnpm_config_manage_package_manager_versions: 'false',
    pnpm_config_pm_on_fail: 'ignore',
    YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
    YARN_ENABLE_TELEMETRY: '0',
    YARN_NPM_MINIMAL_AGE_GATE: '0',
    ...extra,
  }
}

function bashPath() {
  if (!IS_WINDOWS) return 'bash'
  const gitBash = 'C:/Program Files/Git/bin/bash.exe'
  return existsSync(gitBash) ? gitBash : 'bash'
}

interface ShOptions {
  env?: Record<string, string>
  log?: string
  append?: boolean
}

function killTree(pid: number) {
  if (IS_WINDOWS) {
    Bun.spawnSync(['taskkill', '/PID', String(pid), '/T', '/F'])
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}

let runningPid: number | undefined
if (!IS_WINDOWS) {
  // Ctrl+C does not reach children that have their own process group.
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const) {
    process.on(signal, () => {
      if (runningPid) killTree(runningPid)
      process.exit(code)
    })
  }
}

async function sh(command: string, cwd: string, opts: ShOptions = {}) {
  const started = performance.now()
  const proc = Bun.spawn([bashPath(), '-c', `{ ${command}\n} 2>&1`], {
    cwd,
    env: opts.env ?? childEnv(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
    // Gives the child its own process group on POSIX, so a timeout can kill all of it.
    detached: !IS_WINDOWS,
  })
  runningPid = proc.pid
  const reader = proc.stdout.getReader()
  let timedOut = false
  let stopReading: Timer | undefined
  const timer = setTimeout(() => {
    timedOut = true
    killTree(proc.pid)
    // A descendant that left the process group can still hold the pipe open.
    stopReading = setTimeout(() => reader.cancel(), 5_000)
  }, timeoutMs)
  const decoder = new TextDecoder()
  let text = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
  }
  const output = (text + decoder.decode()).replace(
    /\x1b\[[0-9;?]*[A-Za-z]/g,
    '',
  )
  const exitCode = await proc.exited
  runningPid = undefined
  clearTimeout(timer)
  clearTimeout(stopReading)
  if (opts.log) {
    const previous =
      opts.append && existsSync(opts.log)
        ? await readFile(opts.log, 'utf8')
        : ''
    await writeFile(
      opts.log,
      `${previous}$ ${command}\n${output}\n[exit ${exitCode}${timedOut ? ', timed out' : ''}]\n`,
    )
  }
  return {
    exitCode,
    output,
    timedOut,
    seconds: Math.round((performance.now() - started) / 100) / 10,
  }
}

async function ensureTools() {
  for (const dir of [
    'tools',
    'home/AppData/Roaming',
    'home/AppData/Local',
    'tmp',
    'apps',
    'tarballs',
    'logs',
  ]) {
    await mkdir(join(WORK, dir), { recursive: true })
  }
  // Stop parent folders' configs from applying to the clones.
  await writeFile(`${WORK}/.editorconfig`, 'root = true\n')
  await writeFile(`${WORK}/.eslintrc.json`, '{"root":true}\n')
  await writeFile(`${WORK}/tsconfig.json`, '{}\n')
  await writeFile(
    `${HOME}/.gitconfig`,
    '[core]\n\tlongpaths = true\n\tautocrlf = false\n[user]\n\tname = ci\n\temail = ci@example.invalid\n',
  )
  const ready = `${WORK}/tools/.ready`
  if (existsSync(ready)) return
  await writeFile(
    `${WORK}/tools/package.json`,
    JSON.stringify({
      private: true,
      dependencies: {
        node: TOOLS.node,
        npm: TOOLS.npm,
        yarn: TOOLS.yarn,
        pnpm10: `npm:pnpm@${TOOLS.pnpm10}`,
        pnpm11: `npm:pnpm@${TOOLS.pnpm11}`,
      },
    }),
  )
  const res = await sh(
    'npm install --no-audit --no-fund --foreground-scripts',
    `${WORK}/tools`,
  )
  if (res.exitCode !== 0) throw new Error(`Tool install failed:\n${res.output}`)
  await writeFile(ready, '')
}

/** Puts the pinned node first on PATH, plus shims for npm, npx, yarn and the pnpm major the repo asks for. */
async function toolDirs(pnpmMajor: 10 | 11) {
  const modules = `${WORK}/tools/node_modules`
  const shimDir = `${WORK}/tools/shims-pnpm${pnpmMajor}`
  await mkdir(shimDir, { recursive: true })
  for (const [command, pkg] of [
    ['npm', 'npm'],
    ['npx', 'npm'],
    ['yarn', 'yarn'],
    ['pnpm', `pnpm${pnpmMajor}`],
  ]) {
    const bin: Record<string, string> = JSON.parse(
      await readFile(`${modules}/${pkg}/package.json`, 'utf8'),
    ).bin
    await writeShim(shimDir, command, `${modules}/${pkg}/${bin[command]}`)
  }
  // On Windows, node/bin also holds a placeholder text file called `node` that Git Bash picks over node.exe.
  const windowsNode = `${modules}/node/node_modules/node-win-x64/bin`
  return [shimDir, IS_WINDOWS ? windowsNode : `${modules}/node/bin`]
}

async function writeShim(dir: string, command: string, script: string) {
  await writeFile(
    `${dir}/${command}`,
    `#!/bin/sh\nexec node "${script}" "$@"\n`,
    { mode: 0o755 },
  )
  await writeFile(`${dir}/${command}.cmd`, `@node "${script}" %*\r\n`)
}

async function hashDist(dir: string) {
  const files: string[] = []
  async function walk(d: string) {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) await walk(full)
      else files.push(full)
    }
  }
  await walk(join(dir, 'dist'))
  const hash = createHash('sha256')
  for (const file of files.sort()) {
    hash.update(slash(relative(dir, file)))
    hash.update(await readFile(file))
  }
  return hash.digest('hex').slice(0, 12)
}

async function resolveTarget() {
  let source: string
  if (target.endsWith('.tgz')) source = resolve(target)
  else {
    const res = await sh(
      `npm pack ${RTK}@${target} --silent`,
      `${WORK}/tarballs`,
    )
    if (res.exitCode !== 0) throw new Error(`npm pack failed:\n${res.output}`)
    source = join(WORK, 'tarballs', res.output.trim().split('\n').at(-1)!)
  }
  const sha = createHash('sha256')
    .update(await readFile(source))
    .digest('hex')
    .slice(0, 10)
  // The hash in the file name keeps package managers from reusing a cached tarball with the same version.
  const tarball = `${WORK}/tarballs/rtk-${sha}.tgz`
  if (!existsSync(tarball)) await cp(source, tarball)
  const unpacked = `${WORK}/tarballs/rtk-${sha}`
  if (!existsSync(`${unpacked}/package/package.json`)) {
    await mkdir(unpacked, { recursive: true })
    const res = await sh(`tar -xzf ../rtk-${sha}.tgz`, unpacked)
    if (res.exitCode !== 0) throw new Error(`tar failed:\n${res.output}`)
  }
  const pkgDir = `${unpacked}/package`
  const version: string = JSON.parse(
    await readFile(`${pkgDir}/package.json`, 'utf8'),
  ).version
  return { tarball, pkgDir, version, hash: await hashDist(pkgDir) }
}
type Target = Awaited<ReturnType<typeof resolveTarget>>

async function removeWithRetry(path: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rm(path, { recursive: true, force: true })
    } catch (error) {
      if (attempt === 30) throw error
      await Bun.sleep(2000)
    }
  }
}

async function removeFolders(dir: string, names: Set<string>) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === '.git') continue
    const full = join(dir, entry.name)
    // Windows can keep native binaries locked for a while after a test run ends.
    if (names.has(entry.name)) await removeWithRetry(full)
    else await removeFolders(full, names)
  }
}

async function checkout(recipe: Recipe, dir: string, log: string) {
  if (!existsSync(`${dir}/.git/FETCH_HEAD`)) {
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const res = await sh(
      `git init -q && git remote add origin https://github.com/${recipe.repo}.git && git fetch -q --depth=1 origin ${recipe.commit}`,
      dir,
      { log },
    )
    if (res.exitCode !== 0) throw new Error(`Clone failed: ${res.output}`)
  }
  await removeFolders(dir, new Set(['node_modules']))
  const present = await sh(`git cat-file -e ${recipe.commit}^{commit}`, dir)
  if (present.exitCode !== 0)
    await sh(`git fetch -q --depth=1 origin ${recipe.commit}`, dir, {
      log,
      append: true,
    })
  const res = await sh(
    `git checkout -q -f ${recipe.commit} && git clean -fdxq`,
    dir,
    { log, append: true },
  )
  if (res.exitCode !== 0) throw new Error(`Checkout failed: ${res.output}`)
}

const DEP_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
] as const

async function applyOverrides(recipe: Recipe, dir: string, rtk: Target) {
  const overrides: Record<string, string> = {
    ...extraOverrides,
    [RTK]: `file:${rtk.tarball}`,
  }
  const listed = await sh('git ls-files -- package.json "*/package.json"', dir)
  for (const file of listed.output.trim().split('\n')) {
    const path = join(dir, file)
    let pkg: any
    try {
      pkg = JSON.parse(await readFile(path, 'utf8'))
    } catch {
      continue
    }
    let changed = false
    for (const field of DEP_FIELDS) {
      for (const [name, spec] of Object.entries(overrides)) {
        if (!pkg[field]?.[name]) continue
        pkg[field][name] = spec
        changed = true
      }
    }
    if (changed) await writeFile(path, JSON.stringify(pkg, null, 2) + '\n')
  }

  const installDir = join(dir, recipe.installDir ?? '')
  const rootPath = join(installDir, 'package.json')
  const root = JSON.parse(await readFile(rootPath, 'utf8'))
  if (recipe.packageManager === 'npm') {
    root.overrides = { ...root.overrides, ...overrides }
  } else if (recipe.packageManager === 'pnpm') {
    const workspaceFile = join(installDir, 'pnpm-workspace.yaml')
    const yaml = existsSync(workspaceFile)
      ? (Bun.YAML.parse(await readFile(workspaceFile, 'utf8')) as any)
      : {}
    yaml.overrides = {
      ...root.pnpm?.overrides,
      ...yaml.overrides,
      ...overrides,
    }
    yaml.minimumReleaseAge = 0
    yaml.blockExoticSubdeps = false
    yaml.strictDepBuilds = false
    if (root.pnpm?.overrides) root.pnpm.overrides = yaml.overrides
    await writeFile(workspaceFile, JSON.stringify(yaml, null, 2))
  } else {
    root.resolutions = { ...root.resolutions, ...overrides }
  }
  await writeFile(rootPath, JSON.stringify(root, null, 2) + '\n')
}

/** Source edit for 3.0 runs, to show what still fails after the rename. */
async function renameExtraReducers(dir: string) {
  const files = await sh(
    'git grep -lE "\\bextraReducers\\b" -- "*.ts" "*.tsx" "*.js" "*.jsx"',
    dir,
  )
  const names = files.output.trim().split('\n').filter(Boolean)
  for (const name of names) {
    const path = join(dir, name)
    await writeFile(
      path,
      (await readFile(path, 'utf8')).replace(/\bextraReducers\b/g, 'respondTo'),
    )
  }
  return names.length
}

async function findInstalledCopies(dir: string) {
  const found: string[] = []
  async function walk(d: string) {
    let entries
    try {
      entries = await readdir(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (
        entry.name === '.git' ||
        entry.isSymbolicLink() ||
        !entry.isDirectory()
      )
        continue
      const full = slash(join(d, entry.name))
      if (full.endsWith(`/node_modules/${RTK}`)) found.push(full)
      else await walk(full)
    }
  }
  await walk(dir)
  return found
}

async function verifyCopies(dir: string, rtk: Target) {
  const details: { copy: string; hash: string }[] = []
  for (const copy of await findInstalledCopies(dir)) {
    details.push({
      copy: slash(relative(dir, copy)),
      hash: await hashDist(copy),
    })
  }
  return {
    ok: details.length > 0 && details.every((d) => d.hash === rtk.hash),
    details,
  }
}

async function swapInstalledCopies(dir: string, rtk: Target) {
  const copies = await findInstalledCopies(dir)
  if (copies.length === 0)
    throw new Error(
      '--swap needs an existing install; run without --swap first',
    )
  for (const copy of copies) {
    // Remove before copying: pnpm hardlinks files into its store, so writing in place would change the store.
    for (const entry of await readdir(copy)) {
      if (entry !== 'node_modules')
        await rm(join(copy, entry), { recursive: true, force: true })
    }
    await cp(rtk.pkgDir, copy, { recursive: true })
  }
  await removeFolders(
    dir,
    new Set(['.cache', '.vite', '.vitest', '.next', '.jest-cache']),
  )
  await sh(
    'git ls-files -oi --exclude-standard -- "*.tsbuildinfo" | grep -v "node_modules/.*/node_modules" | xargs -r -d "\\n" rm -f --',
    dir,
  )
}

function summarize(step: StepName, output: string, passed: boolean) {
  const lines = output.split('\n').map((l) => l.trim())
  if (step === 'test') {
    const counts = lines
      .filter((l) => /^(Tests|Test Files|Test Suites):?\s+.*\d/.test(l))
      .join('; ')
    if (counts) return counts
  }
  if (passed) return undefined
  const typeErrors = lines.filter((l) => /error TS\d+/.test(l))
  if (typeErrors.length)
    return `${typeErrors.length} TS errors; first: ${typeErrors[0].slice(0, 300)}`
  const error = lines.find((l) =>
    /(\berror\b|cannot find|not exported|failed to|ERR_)/i.test(l),
  )
  return (error ?? lines.filter(Boolean).at(-1) ?? '').slice(0, 300)
}

async function fetchBerry(version: string) {
  const dir = `${WORK}/tools/berry-${version}`
  const file = `${dir}/node_modules/@yarnpkg/cli-dist/bin/yarn.js`
  if (!existsSync(file)) {
    await mkdir(dir, { recursive: true })
    await writeFile(`${dir}/package.json`, '{"private":true}')
    const res = await sh(
      `npm install @yarnpkg/cli-dist@${version} --no-audit --no-fund`,
      dir,
    )
    if (res.exitCode !== 0)
      throw new Error(`Could not get yarn ${version}: ${res.output}`)
  }
  return file
}

async function appEnv(recipe: Recipe, installDir: string) {
  const declared: string =
    JSON.parse(await readFile(join(installDir, 'package.json'), 'utf8'))
      .packageManager ?? ''
  const dirs = await toolDirs(declared.includes('pnpm@11') ? 11 : 10)
  if (recipe.packageManager === 'yarn-berry') {
    const releaseDir = join(installDir, '.yarn/releases')
    const release = existsSync(releaseDir)
      ? (await readdir(releaseDir))[0]
      : undefined
    const yarnFile = release
      ? slash(join(releaseDir, release))
      : await fetchBerry(declared.match(/yarn@([\d.]+)/)?.[1] ?? '4')
    const shim = `${WORK}/tools/yarn-shim-${recipe.name}`
    await mkdir(shim, { recursive: true })
    await writeShim(shim, 'yarn', yarnFile)
    dirs.unshift(shim)
  }
  return childEnv(recipe.env, dirs)
}

const INSTALL: Record<Recipe['packageManager'], string> = {
  npm: 'npm install --no-audit --no-fund',
  pnpm: 'pnpm install --no-frozen-lockfile --config.strict-peer-dependencies=false',
  yarn1: 'yarn install --non-interactive --ignore-engines',
  'yarn-berry': 'yarn install',
}

async function runApp(
  recipe: Recipe,
  rtk: Target,
  run: number,
): Promise<RunResult> {
  const dir = `${WORK}/apps/${recipe.name}`
  const logDir = `${WORK}/logs/${label}/${recipe.name}/${run}`
  await mkdir(logDir, { recursive: true })
  const result: RunResult = {
    app: recipe.name,
    label,
    target: basename(target),
    run,
    startedAt: new Date().toISOString(),
    steps: [],
  }
  const record = (step: StepResult) => {
    result.steps.push(step)
    console.log(
      `  ${step.step.padEnd(9)} ${step.status.padEnd(7)} ${String(step.seconds).padStart(6)}s  ${step.summary ?? ''}`,
    )
  }
  const started = performance.now()
  const elapsed = () => Math.round((performance.now() - started) / 100) / 10
  const installDir = join(dir, recipe.installDir ?? '')
  const appDir = join(dir, recipe.appDir ?? recipe.installDir ?? '')
  const installLog = `${logDir}/install.log`
  let env: Record<string, string>

  try {
    if (args.swap) {
      await swapInstalledCopies(dir, rtk)
      env = await appEnv(recipe, installDir)
      record({
        step: 'install',
        status: 'pass',
        seconds: elapsed(),
        summary: 'swapped files in the existing install',
      })
    } else {
      await checkout(recipe, dir, installLog)
      env = await appEnv(recipe, installDir)
      await applyOverrides(recipe, dir, rtk)
      const renamed = args['rename-extra-reducers']
        ? await renameExtraReducers(dir)
        : 0
      for (const { file, edit } of appChanges[recipe.name] ?? []) {
        await writeFile(
          join(dir, file),
          edit(await readFile(join(dir, file), 'utf8')),
        )
      }
      let res = await sh(
        recipe.install ?? INSTALL[recipe.packageManager],
        installDir,
        { env, log: installLog, append: true },
      )
      for (const extra of recipe.afterInstall ?? []) {
        if (res.exitCode !== 0) break
        res = await sh(extra, appDir, { env, log: installLog, append: true })
      }
      const ok = res.exitCode === 0
      record({
        step: 'install',
        status: res.timedOut ? 'timeout' : ok ? 'pass' : 'fail',
        seconds: elapsed(),
        exitCode: res.exitCode,
        summary: ok
          ? renamed
            ? `renamed extraReducers in ${renamed} files`
            : undefined
          : summarize('install', res.output, false),
        log: installLog,
      })
      if (!ok) return result
    }
  } catch (error) {
    record({
      step: 'install',
      status: 'fail',
      seconds: elapsed(),
      summary: String(error).slice(0, 400),
      log: installLog,
    })
    return result
  }

  const check = await verifyCopies(dir, rtk)
  record({
    step: 'verify',
    status: check.ok ? 'pass' : 'fail',
    seconds: 0,
    summary: `expected dist ${rtk.hash}, installed: ${check.details.map((d) => `${d.copy}=${d.hash}`).join(', ') || 'none'}`,
  })
  if (!check.ok) return result

  for (const step of ['build', 'typecheck', 'test'] as const) {
    const command = recipe[step]
    if (!command || !wantedSteps.has(step)) {
      record({ step, status: 'skipped', seconds: 0 })
      continue
    }
    const log = `${logDir}/${step}.log`
    const res = await sh(command, appDir, { env, log })
    record({
      step,
      status: res.timedOut ? 'timeout' : res.exitCode === 0 ? 'pass' : 'fail',
      seconds: res.seconds,
      exitCode: res.exitCode,
      summary: summarize(step, res.output, res.exitCode === 0),
      log,
    })
  }
  return result
}

function renderTable(results: RunResult[]) {
  const steps: StepName[] = ['install', 'verify', 'build', 'typecheck', 'test']
  const lines = [
    `| App | Run | ${steps.join(' | ')} | Total |`,
    `|---|---|${steps.map(() => '---').join('|')}|---|`,
  ]
  for (const r of results) {
    const cells = steps.map((name) => {
      const step = r.steps.find((s) => s.step === name)
      if (!step) return 'not run'
      if (step.status === 'skipped') return '–'
      return name === 'verify'
        ? step.status
        : `${step.status} (${Math.round(step.seconds)}s)`
    })
    lines.push(
      `| ${r.app} | ${r.run} | ${cells.join(' | ')} | ${Math.round(r.steps.reduce((sum, s) => sum + s.seconds, 0))}s |`,
    )
  }
  return lines.join('\n')
}

await ensureTools()
const rtk = await resolveTarget()
const selected = args.apps
  ? args.apps
      .split(',')
      .map(
        (name) =>
          recipes.find((r) => r.name === name) ?? fail(`Unknown app: ${name}`),
      )
  : recipes

console.log(
  `${RTK} ${rtk.version} (dist ${rtk.hash}) as "${label}", work folder ${WORK}`,
)
const outDir = join(HERE, 'results', label)
await mkdir(outDir, { recursive: true })
const results: RunResult[] = []
for (const recipe of selected) {
  for (let run = 1; run <= Number(args.runs); run++) {
    console.log(`\n${recipe.name} (run ${run}/${args.runs})`)
    const result = await runApp(recipe, rtk, run)
    results.push(result)
    await writeFile(
      join(outDir, `${recipe.name}.${run}.json`),
      JSON.stringify(result, null, 2) + '\n',
    )
  }
  if (args.clean)
    await rm(`${WORK}/apps/${recipe.name}`, {
      recursive: true,
      force: true,
      maxRetries: 5,
    })
}

const isFailure = (s: StepResult) =>
  s.status === 'fail' || s.status === 'timeout'
const failures = results.flatMap((r) =>
  r.steps
    .filter(isFailure)
    .map(
      (s) =>
        `- **${r.app}** run ${r.run}, ${s.step}: ${s.summary ?? 'no summary'}`,
    ),
)
const report = [
  `# ${label}`,
  '',
  `RTK ${rtk.version}, dist hash \`${rtk.hash}\`, target \`${basename(target)}\`${args.with ? `, with ${args.with}` : ''}${args['rename-extra-reducers'] ? ', extraReducers renamed to respondTo' : ''}`,
  '',
  renderTable(results),
  '',
  ...(failures.length ? ['## Failures', '', ...failures, ''] : []),
].join('\n')
await writeFile(
  join(outDir, args.apps ? 'summary-partial.md' : 'summary.md'),
  report,
)
console.log(`\n${report}`)
process.exit(failures.length ? 1 : 0)
