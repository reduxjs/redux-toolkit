// Usage, from packages/toolkit:
//   MUTATE=src/query/core/buildMiddleware/cacheCollection.ts ../../node_modules/.bin/stryker run
const mutate = (process.env.MUTATE ?? '').split(',').filter(Boolean)
if (mutate.length === 0) throw new Error('Set MUTATE to the file(s) to mutate')
const name = mutate[0]
  .split('/')
  .pop()
  .replace(/\.ts.*$/, '')

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  packageManager: 'pnpm',
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  vitest: { configFile: 'vitest.stryker.config.mts', related: true },
  mutate,
  concurrency: 4,
  timeoutMS: 20000,
  timeoutFactor: 2,
  ignorePatterns: ['dist', 'bench', 'etc', 'skills', 'reports'],
  reporters: ['json', 'clear-text'],
  clearTextReporter: { logTests: false, reportTests: false, allowColor: false },
  jsonReporter: { fileName: `reports/mutation/${name}.json` },
  tempDirName: '.stryker-tmp',
}
