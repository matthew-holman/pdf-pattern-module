import { Miniflare } from 'miniflare'
import { bundle } from '../bundle.js'
import type { ParityInput } from '../shared.js'

/** Runs every fixture inside workerd (via Miniflare); returns its canonical JSON. */
export async function runWorkerd(inputs: ParityInput[]): Promise<string> {
  const script = await bundle('./workerd/worker.ts', 'neutral')
  // Explicit module list: Miniflare's dependency scan rejects pdf.js's dynamic import(workerSrc),
  // which never runs here (the worker module is bundled and registered in-thread).
  const mf = new Miniflare({
    modules: [{ type: 'ESModule', path: 'parity.mjs', contents: script }],
    compatibilityDate: '2025-07-01',
  })
  try {
    const res = await mf.dispatchFetch('http://parity.test/', { method: 'POST', body: JSON.stringify(inputs) })
    const text = await res.text()
    if (!res.ok) throw new Error(`workerd failed (${res.status}): ${text}`)
    return text
  } finally {
    await mf.dispose()
  }
}
