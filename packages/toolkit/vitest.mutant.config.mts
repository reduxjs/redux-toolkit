import { readFileSync } from 'node:fs'
import { mergeConfig } from 'vitest/config'
import base from './vitest.config.mjs'

// Applies one mutant from a Stryker JSON report in memory:
//   MUTANT=cacheCollection:5 vitest run --config vitest.mutant.config.mts <test>
const [report, id] = process.env.MUTANT!.split(':')
const { files } = JSON.parse(
  readFileSync(`reports/mutation/${report}.json`, 'utf8'),
)
const match = Object.entries<any>(files)
  .flatMap(([file, { source, mutants }]) =>
    mutants.map((mutant: any) => ({ file, source, mutant })),
  )
  .find(({ mutant }) => mutant.id === id)
if (!match) throw new Error(`No mutant ${id} in the ${report} report`)
const { file, source, mutant } = match
const lines = source.split('\n')
const offset = (p: { line: number; column: number }) =>
  lines
    .slice(0, p.line - 1)
    .reduce((n: number, l: string) => n + l.length + 1, 0) +
  p.column -
  1
const { start, end } = mutant.location
const mutated =
  source.slice(0, offset(start)) +
  mutant.replacement +
  source.slice(offset(end))

export default mergeConfig(base, {
  plugins: [
    {
      name: 'apply-mutant',
      enforce: 'pre',
      transform(code: string, moduleId: string) {
        if (!moduleId.replace(/\\/g, '/').split('?')[0].endsWith(file)) return
        if (code.replace(/\r/g, '') !== source.replace(/\r/g, ''))
          throw new Error('Source differs from the report')
        console.log('MUTANT APPLIED', mutant.id, mutant.replacement)
        return mutated
      },
    },
  ],
})
