// Compares the type-checking cost of RTK fixtures against one or more builds.
//
//   pnpm bench:types --dist master=../../../rtk-master/packages/toolkit/dist --dist head=dist
//
// See bench/README.md for details.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fixtures, type FixtureName } from './fixtures.mjs'

const { values } = parseArgs({
  options: {
    dist: { type: 'string', multiple: true },
    fixture: { type: 'string', multiple: true },
    runs: { type: 'string', default: '1' },
  },
})

const pkgDir = resolve(import.meta.dirname, '../..')
const outDir = join(pkgDir, 'node_modules/.cache/rtk-type-bench')
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
const runs = Number(values.runs)

// 2.x builds emit `.d.ts` files; ESM-only builds emit `.d.mts`.
const typesFile = (dist: string, base: string) =>
  ['.d.mts', '.d.ts']
    .map((ext) => join(dist, base + ext))
    .find((file) => existsSync(file))

const dists = (values.dist ?? ['current=dist']).map((spec) => {
  const eq = spec.indexOf('=')
  const name = eq === -1 ? spec : spec.slice(0, eq)
  const path = resolve(eq === -1 ? spec : spec.slice(eq + 1))
  if (!typesFile(path, 'query/react/index')) {
    throw new Error(
      `${path} has no query/react/index.d.mts or .d.ts. Run \`pnpm build-only\` there first.`,
    )
  }
  return { name, path }
})

const fixtureSpecs = (values.fixture ?? ['app', 'hooks', 'micro'])
  .flatMap((f) => f.split(','))
  .map((spec) => {
    const [name, arg] = spec.split(':')
    if (!(name in fixtures)) {
      throw new Error(
        `Unknown fixture "${name}". Choose from: ${Object.keys(fixtures).join(', ')}`,
      )
    }
    const create = fixtures[name as FixtureName]
    if (arg !== undefined && !(Number(arg) > 0)) {
      throw new Error(`Fixture size must be a positive number: "${spec}"`)
    }
    return {
      key: arg ? `${name}-${arg}` : name,
      label: arg ? `${name}:${arg}` : name,
      fixture: arg ? create(Number(arg)) : create(),
    }
  })

const pick = (out: string, name: string) =>
  Number(out.match(new RegExp(`^${name}:\\s+([\\d.]+)`, 'm'))?.[1] ?? NaN)

const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function measure(dir: string, roots: string[], dist: string, name: string) {
  const entry = (base: string) => [relative(dir, typesFile(dist, base)!)]
  const config = join(dir, `tsconfig.${name}.json`)
  writeFileSync(
    config,
    JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          target: 'esnext',
          module: 'esnext',
          moduleResolution: 'bundler',
          lib: ['DOM', 'ESNext'],
          jsx: 'react-jsx',
          types: [],
          skipLibCheck: true,
          noEmit: true,
          paths: {
            '@reduxjs/toolkit': entry('index'),
            '@reduxjs/toolkit/query': entry('query/index'),
            '@reduxjs/toolkit/query/react': entry('query/react/index'),
            '@reduxjs/toolkit/react': entry('react/index'),
          },
        },
        files: roots,
      },
      null,
      2,
    ),
  )

  const checks: number[] = []
  let types = NaN
  let instantiations = NaN
  let errors: string[] = []
  for (let i = 0; i < runs; i++) {
    const result = spawnSync(
      process.execPath,
      [tsc, '-p', config, '--extendedDiagnostics'],
      { encoding: 'utf8' },
    )
    const out = result.stdout + result.stderr
    types = pick(out, 'Types')
    instantiations = pick(out, 'Instantiations')
    checks.push(pick(out, 'Check time'))
    errors = out.split('\n').filter((line) => line.includes('error TS'))
  }
  return { types, instantiations, check: median(checks), errors }
}

const fmt = (n: number) => n.toLocaleString('en-US')
const pct = (n: number, base: number) => {
  const d = ((n - base) / base) * 100
  return `${d > 0 ? '+' : ''}${d.toFixed(1)}%`
}

rmSync(outDir, { recursive: true, force: true })

for (const { key, label, fixture } of fixtureSpecs) {
  const dir = join(outDir, key)
  for (const [file, source] of Object.entries(fixture.files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), source)
  }

  const rows = dists.map((d) => ({
    name: d.name,
    ...measure(dir, fixture.roots, d.path, d.name),
  }))
  const base = rows[0]
  const table = [
    ['build', 'types', 'instantiations', 'vs first', `check (s)`],
    ...rows.map((r, i) => [
      r.name,
      fmt(r.types),
      fmt(r.instantiations),
      i === 0 ? '' : pct(r.instantiations, base.instantiations),
      r.check.toFixed(2),
    ]),
  ]
  const widths = table[0].map((_, col) =>
    Math.max(...table.map((row) => row[col].length)),
  )

  console.log(`\n${label}: ${fixture.description}`)
  for (const row of table) {
    console.log(
      row
        .map((cell, col) =>
          col === 0 ? cell.padEnd(widths[col]) : cell.padStart(widths[col]),
        )
        .join('  '),
    )
  }
  for (const r of rows.filter((r) => r.errors.length)) {
    console.log(`\n${r.name}: ${r.errors.length} type errors`)
    console.log(r.errors.slice(0, 5).join('\n'))
  }
}

console.log(
  `\nCheck time is the median of ${runs} run(s) and varies with machine load. Type and instantiation counts are deterministic.`,
)
console.log(`Fixtures and tsconfigs: ${outDir}`)
