export type PackageManager = 'npm' | 'pnpm' | 'yarn1' | 'yarn-berry'

export interface Recipe {
  name: string
  /** GitHub owner/name */
  repo: string
  /** Full commit SHA. Bump deliberately, then rerun the baseline. */
  commit: string
  /** Folder that holds the lockfile, relative to the repo root. */
  installDir?: string
  /** Folder the build, typecheck and test commands run in, relative to the repo root. */
  appDir?: string
  packageManager: PackageManager
  /** Replaces the default install command for the package manager. */
  install?: string
  /** Extra commands that belong to the install step, such as code generation. */
  afterInstall?: string[]
  build?: string
  typecheck?: string
  test?: string
  env?: Record<string, string>
  /** React major the app uses at the pinned commit. */
  react: 18 | 19
  /** RTK features and tooling this app adds to the set. */
  covers: string[]
  /** Why a step is missing or a test is excluded. */
  notes?: string[]
}

export type StepName = 'install' | 'verify' | 'build' | 'typecheck' | 'test'

export interface StepResult {
  step: StepName
  status: 'pass' | 'fail' | 'timeout' | 'skipped'
  seconds: number
  exitCode?: number | null
  /** Test counts or the first error lines. */
  summary?: string
  log?: string
}

export interface RunResult {
  app: string
  label: string
  target: string
  run: number
  startedAt: string
  steps: StepResult[]
}

/** Source edits per app name, applied after checkout. `file` is relative to the repo root. */
export type AppChanges = Record<
  string,
  { file: string; edit: (source: string) => string }[]
>
