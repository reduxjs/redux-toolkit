/**
 * Makes copies of a published Redux Toolkit 2.17.0 tarball that each contain one deliberate break,
 * to check that the ecosystem set notices it.
 *
 *   bun break.ts <rtk-2.17.0.tgz> <output folder> [break name...]
 *
 * Every edit must match exactly once per listed file, so a break can't be applied to only some builds.
 */
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

type Edit = { files: string[]; find: RegExp; replace: string }

const core = [
  'dist/redux-toolkit.modern.mjs',
  'dist/redux-toolkit.legacy-esm.js',
]
const coreDev = 'dist/cjs/redux-toolkit.development.cjs'
const coreMinEsm = 'dist/redux-toolkit.browser.mjs'
const coreMinCjs = 'dist/cjs/redux-toolkit.production.min.cjs'
const queryReadable = [
  'dist/query/rtk-query.modern.mjs',
  'dist/query/rtk-query.legacy-esm.js',
  'dist/query/cjs/rtk-query.development.cjs',
]
const queryMinified = [
  'dist/query/rtk-query.browser.mjs',
  'dist/query/cjs/rtk-query.production.min.cjs',
]
const types = ['dist/index.d.ts', 'dist/index.d.mts']

const missingExport = (name: string): Edit[] => [
  {
    files: core,
    find: new RegExp(`(\\nexport \\{[^}]*?) ${name},`),
    replace: '$1',
  },
  {
    files: [coreDev],
    find: new RegExp(`\\nexports\\.${name} = ${name};`),
    replace: '',
  },
  { files: [coreMinEsm], find: new RegExp(`[\\w$]+ as ${name},`), replace: '' },
  {
    files: [coreMinCjs],
    find: new RegExp(`exports\\.${name}=[\\w$]+,`),
    replace: '',
  },
  {
    files: types,
    find: new RegExp(`(\\nexport \\{[^}]*?) ${name},`),
    replace: '$1',
  },
]

const breaks: Record<string, Edit[]> = {
  /** Mutations no longer refetch the queries whose tags they invalidate. */
  'tag-invalidation': [
    {
      files: queryReadable,
      find: /else invalidateEntry\(queryCacheKey, mwApi\);/,
      replace: 'else void 0;',
    },
    {
      files: queryMinified,
      find: /(\w\?[\w$]+\.invalidatedRequestIds\.add\(\w\.requestId\)):[\w$]+\(\w,\w\)/,
      replace: '$1:void 0',
    },
  ],
  /** `createEntityAdapter` is gone from the entry point, both the value and its type. */
  'missing-entity-adapter': missingExport('createEntityAdapter'),
  /** `createListenerMiddleware` is gone from the entry point, both the value and its type. */
  'missing-listener-middleware': missingExport('createListenerMiddleware'),
  /** `SerializedError['message']`, the type of `action.error.message` and `result.error.message`, becomes `unknown`. */
  'serialized-error-type': [
    {
      files: types,
      find: /(interface SerializedError \{\s+name\?: string;\s+message\?: )string;/,
      replace: '$1unknown;',
    },
  ],
  /** `PayloadAction['payload']` loses its type and becomes `any`. */
  'payload-any-type': [
    {
      files: types,
      find: /(\ntype PayloadAction<[^\n]+\n\s+payload: )P;/,
      replace: '$1any;',
    },
  ],
}

const [source, outDir, ...names] = Bun.argv.slice(2)
if (!source || !outDir)
  throw new Error(
    'Usage: bun break.ts <rtk.tgz> <output folder> [break name...]',
  )

const run = async (cmd: string[], cwd: string) => {
  const proc = Bun.spawn(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' })
  if (await proc.exited) throw new Error(`${cmd.join(' ')} failed`)
}

await mkdir(outDir, { recursive: true })
for (const name of names.length ? names : Object.keys(breaks)) {
  const edits = breaks[name]
  if (!edits)
    throw new Error(
      `Unknown break "${name}". Known: ${Object.keys(breaks).join(', ')}`,
    )
  const dir = await mkdtemp(join(tmpdir(), `rtk-${name}-`))
  try {
    await copyFile(source, join(dir, 'in.tgz'))
    await run(['tar', '-xzf', 'in.tgz'], dir)
    let count = 0
    for (const { files, find, replace } of edits) {
      for (const file of files) {
        const path = join(dir, 'package', file)
        const text = await readFile(path, 'utf8')
        const matches = text.match(new RegExp(find, 'g'))?.length ?? 0
        if (matches !== 1)
          throw new Error(
            `${name}: expected 1 match in ${file}, found ${matches}`,
          )
        await writeFile(path, text.replace(find, replace))
        count++
      }
    }
    await run(['tar', '-czf', 'out.tgz', 'package'], dir)
    const out = resolve(outDir, `rtk-2.17.0-${name}.tgz`)
    await copyFile(join(dir, 'out.tgz'), out)
    console.log(`${name}: ${count} files edited -> ${out}`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
