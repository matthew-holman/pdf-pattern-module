/**
 * Cross-runtime parity: runs every fixture in Node, a browser Web Worker and workerd, writes
 * tools/parity/out/<runtime>.json and fails unless all are byte-identical.
 *
 *   npm run parity                 # all three
 *   npm run parity -- node browser # a subset
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runBrowser } from './browser/run.js'
import { loadInputs } from './inputs.js'
import { runAll } from './shared.js'
import { runWorkerd } from './workerd/run.js'

const RUNTIMES = { node: runAll, browser: runBrowser, workerd: runWorkerd } as const
type Runtime = keyof typeof RUNTIMES

const out = join(dirname(fileURLToPath(import.meta.url)), 'out')
const asked = process.argv.slice(2).filter((a): a is Runtime => a in RUNTIMES)
const runtimes: Runtime[] = asked.length ? asked : ['node', 'browser', 'workerd']

const inputs = await loadInputs()
await mkdir(out, { recursive: true })
const results: [Runtime, string][] = []
for (const rt of runtimes) {
  const t0 = performance.now()
  const json = await RUNTIMES[rt](inputs)
  await writeFile(join(out, `${rt}.json`), json + '\n')
  results.push([rt, json])
  console.log(`${rt.padEnd(8)} ${inputs.length} fixtures  ${json.length} bytes  ${Math.round(performance.now() - t0)} ms`)
}

const [[refName, ref]] = results as [[Runtime, string]]
let failed = false
for (const [rt, json] of results.slice(1)) {
  if (json === ref) continue
  failed = true
  let i = 0
  while (i < json.length && json[i] === ref[i]) i++
  console.error(`MISMATCH ${rt} vs ${refName} at byte ${i}:\n  ${refName}: …${ref.slice(Math.max(0, i - 80), i + 80)}…\n  ${rt}: …${json.slice(Math.max(0, i - 80), i + 80)}…`)
}
if (failed) process.exit(1)
console.log(`parity OK: ${runtimes.join(', ')} byte-identical`)
