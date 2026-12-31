// Checks that the packed RTK build emits portable declarations, for each example
// and TypeScript version. Used by the `test-type-portability` CI job:
//
//   node check-all.mjs --tarball <package.tgz> --examples a,b --ts 5.6,6.0
//
// The TypeScript versions come from `.github/ts-matrix`, which must be installed
// first. Every combination runs even after a failure. Exits non-zero if any failed.
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    tarball: { type: 'string' },
    examples: { type: 'string' },
    ts: { type: 'string' },
  },
})

if (!values.tarball || !values.examples || !values.ts) {
  console.error('Required: --tarball <path> --examples <a,b> --ts <5.6,6.0>')
  process.exit(1)
}

const tarball = resolve(values.tarball)
const examples = values.examples.split(',')
const tsVersions = values.ts.split(',')

// Three flags here, none of them cosmetic.
//
// `--ignore-workspace`: pnpm resolves a dependency to a same-named workspace
// project whenever one exists, and that wins over a `file:` tarball specifier,
// over `linkWorkspacePackages: false`, and over a `pnpm-workspace.yaml`
// override. All three were tried and all three still produced
// `version: link:../../../packages/toolkit` in the lockfile, so the job would
// have typechecked the unbuilt workspace sources instead of the published
// artifact. Detaching the example is the only thing that works.
//
// `--node-linker=hoisted`: a detached install does not inherit the root
// `pnpm-workspace.yaml`, so it falls back to pnpm's isolated layout, where immer
// lands at `node_modules/.pnpm/immer@11.1.17/node_modules/immer`. That path is
// not nameable, so every RTK Query util fails TS2883 ("cannot be named without a
// reference to 'Patch'"). Verified: hoisted passes, isolated produces 7 TS2883
// errors.
//
// `--ignore-scripts`: a detached install does not inherit the root `allowBuilds`
// allowlist either and would fail on esbuild. This only runs `tsc`, so no native
// binary is needed.
const pnpmAdd =
  'pnpm add --ignore-workspace --ignore-scripts --node-linker=hoisted'

// `tsc` is invoked directly rather than through the package's own `test` script.
// `pnpm run` performs an implicit workspace install when the manifest and
// lockfile disagree, which re-links `@reduxjs/toolkit` back to the workspace
// sources and undoes the tarball install. `--ignore-workspace` on `pnpm run`
// does not prevent it.
const tsMatrix = join(
  import.meta.dirname,
  '../../.github/ts-matrix/node_modules',
)
const node10Flags =
  '--moduleResolution Node10 --preserveSymLinks --verbatimModuleSyntax false'

const failures = []

for (const example of examples) {
  const cwd = join(import.meta.dirname, example)
  const manifestPath = join(cwd, 'package.json')
  const originalManifest = readFileSync(manifestPath, 'utf8')

  const run = (command) => {
    console.log(`$ ${command}`)
    return (
      spawnSync(command, { cwd, shell: true, stdio: 'inherit' }).status === 0
    )
  }

  const editManifest = (edit) => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    edit(manifest)
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  }

  const step = (name, command) => {
    console.log(`::group::${name}`)
    const passed = run(command)
    console.log('::endgroup::')
    if (!passed) {
      console.log(`::error::Failed: ${name}`)
      failures.push(name)
    }
    return passed
  }

  try {
    editManifest((manifest) => {
      delete manifest.dependencies['@reduxjs/toolkit']
    })

    if (
      !step(`${example}: install build artifact`, `${pnpmAdd} "${tarball}"`)
    ) {
      continue
    }

    for (const ts of tsVersions) {
      const label = `${example}, TS ${ts}`

      // Every version has a binary named `tsc`, so each one is run by path.
      const tsc = `node "${join(tsMatrix, `ts${ts}`, 'bin/tsc')}"`
      const emit = (name, flags = '') => {
        rmSync(join(cwd, 'dist'), { recursive: true, force: true })
        return step(name, `${tsc} -p tsconfig.json ${flags}`.trim())
      }

      run(`${tsc} --version`)

      if (emit(`${label}: tsconfig moduleResolution`)) {
        step(
          `${label}: emitted declarations do not reference Immer types`,
          'node ../check-no-immer-types.mjs dist',
        )
      }

      if (!ts.startsWith('5.')) {
        continue
      }

      emit(`${label}: Node10`, `--module CommonJS ${node10Flags}`)

      if (example !== 'nodenext-cjs') {
        const manifest = readFileSync(manifestPath, 'utf8')
        editManifest((manifest) => {
          manifest.type = 'module'
        })
        emit(`${label}: Node10, type module`, `--module ESNext ${node10Flags}`)
        // The next TypeScript version must start from the original module type.
        writeFileSync(manifestPath, manifest)
      }
    }
  } finally {
    writeFileSync(manifestPath, originalManifest)
  }
}

if (failures.length > 0) {
  console.log(`\n${failures.length} failed:\n  ${failures.join('\n  ')}`)
  process.exit(1)
}

console.log('\nAll type portability checks passed.')
