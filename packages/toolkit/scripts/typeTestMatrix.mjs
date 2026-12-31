// Runs the type tests with several TypeScript versions, one after another. Used
// by the `test-types` CI job:
//
//   node scripts/typeTestMatrix.mjs --ts 5.6,6.0
//
// The versions come from `.github/ts-matrix`, which must be installed first.
// Every version runs even after a failure. Exits non-zero if any failed.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { ts: { type: 'string' } } })

if (!values.ts) {
  console.error('Required: --ts <5.6,6.0>')
  process.exit(1)
}

const packageRoot = join(import.meta.dirname, '..')
const tsMatrix = join(packageRoot, '../../.github/ts-matrix/node_modules')
const failures = []

for (const ts of values.ts.split(',')) {
  // Every version has a binary named `tsc`, so each one is run by path.
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [join(tsMatrix, `ts${ts}`, 'bin/tsc'), ...args],
      { cwd: packageRoot, stdio: 'inherit' },
    ).status === 0

  // TS 5.x rejects this value.
  const deprecations = ts.startsWith('5.')
    ? []
    : ['--ignoreDeprecations', '6.0']

  console.log(`::group::Type tests with TS ${ts}`)
  const passed =
    run('--version') &&
    run('-p', 'tsconfig.test.json', '--noEmit', ...deprecations)
  console.log('::endgroup::')

  if (!passed) {
    console.log(`::error::Type tests failed with TS ${ts}`)
    failures.push(ts)
  }
}

if (failures.length > 0) {
  console.log(`\nFailed with TS ${failures.join(', ')}`)
  process.exit(1)
}

console.log('\nType tests passed with every version.')
