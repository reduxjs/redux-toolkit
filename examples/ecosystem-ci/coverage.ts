/**
 * Counts Redux Toolkit API usage in the cloned apps, split into app code and test code.
 *
 *   bun coverage.ts [--work dir]
 *
 * Run it after run.ts has cloned the apps. Prints one JSON object per app.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { recipes } from './recipes'

const flag = Bun.argv.indexOf('--work')
const work = flag > 0 ? Bun.argv[flag + 1] : process.env.ECOSYSTEM_CI_WORK
if (!work) throw new Error('Pass --work <dir> or set ECOSYSTEM_CI_WORK')

const patterns: Record<string, RegExp> = {
  createSlice: /\bcreateSlice\(/g,
  extraReducers: /\bextraReducers\b/g,
  extraReducersObject: /\bextraReducers\s*:\s*\{/g,
  createReducer: /\bcreateReducer\(/g,
  createAsyncThunk: /\bcreateAsyncThunk\b/g,
  createEntityAdapter: /\bcreateEntityAdapter\b/g,
  createListenerMiddleware: /\bcreateListenerMiddleware\b/g,
  createApi: /\bcreateApi\(|\binjectEndpoints\(/g,
  invalidatesTags: /\binvalidatesTags\b/g,
  isAnyOf: /\bisAnyOf\(/g,
  payloadAction: /\bPayloadAction\b/g,
  errorMessage: /\baction\.error\??\.message\b/g,
  customMiddleware: /:\s*Middleware\b/g,
  combineSlices: /\bcombineSlices\(/g,
  requireRtk: /require\(['"]@reduxjs\/toolkit/g,
  deepImport: /@reduxjs\/toolkit\/(dist|src)/g,
}

for (const recipe of recipes) {
  const root = join(work, 'apps', recipe.name)
  if (!existsSync(root)) continue
  const listed = Bun.spawnSync(
    [
      'git',
      'ls-files',
      '--',
      '*.ts',
      '*.tsx',
      '*.js',
      '*.jsx',
      '*.mts',
      '*.cjs',
      '*.mjs',
    ],
    { cwd: root },
  )
  const files = listed.stdout.toString().split('\n').filter(Boolean)
  const app: Record<string, number> = {}
  const tests: Record<string, number> = {}
  for (const file of files) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    const text = await Bun.file(path).text()
    const into = /(^|\/)(__tests__|tests?)\/|\.(test|spec)\./.test(file)
      ? tests
      : app
    for (const [name, pattern] of Object.entries(patterns)) {
      const n = text.match(pattern)?.length ?? 0
      if (n) into[name] = (into[name] ?? 0) + n
    }
  }
  console.log(
    JSON.stringify({
      app: recipe.name,
      files: files.length,
      used: app,
      usedInTests: tests,
    }),
  )
}
