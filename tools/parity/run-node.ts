/**
 * Writes the canonical JSON of every fixture's outputs under Node to tools/parity/out/node.json.
 * The browser Web Worker (Playwright) and workerd runners must write byte-identical files;
 * those runners are not wired yet (docs/decisions.md D-12).
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { canonicalJson, RULES_VERSION } from '@sewprinty/pattern-core'
import { createPdfjsReader } from '@sewprinty/pattern-pdfjs'
import { runFixture } from '@sewprinty/pattern-fixtures'
import { listFixtures, loadFixture } from '../../packages/fixtures/src/corpus.js'

const out = join(dirname(fileURLToPath(import.meta.url)), 'out')
const reader = createPdfjsReader()
const result: Record<string, unknown> = {}
for (const name of await listFixtures()) {
  const { bytes, expected } = await loadFixture(name)
  result[name] = await runFixture(bytes, expected, reader)
}
await mkdir(out, { recursive: true })
const json = canonicalJson({ runtime: 'node', rulesVersion: RULES_VERSION, fixtures: result })
await writeFile(join(out, 'node.json'), json + '\n')
console.log(`wrote ${join(out, 'node.json')} (${json.length} bytes)`)
