/** Writes webapp/src/manifest.ts the way build/manifest/main.go does. Runs in the webapp folder. */
import { readFileSync, writeFileSync } from 'node:fs'

const manifest = {
  version: '0.0.0',
  ...JSON.parse(readFileSync('../plugin.json', 'utf8')),
}
const json = JSON.stringify(manifest, null, 4)
  .replaceAll('\\', '\\\\')
  .replaceAll('`', '\\`')
  .replaceAll('${', '\\${')

writeFileSync(
  'src/manifest.ts',
  `const manifest = JSON.parse(\`${json}\`)

export default manifest
export const id = manifest.id
export const version = manifest.version
`,
)
