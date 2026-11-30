import { chromium, type Browser } from 'playwright'
import { bundle } from '../bundle.js'
import type { ParityInput } from '../shared.js'

const ORIGIN = 'http://parity.test'

/** Bundled Chromium (CI); falls back to an installed Chrome where Playwright has no build (macOS 13). */
async function launch(): Promise<Browser> {
  try {
    return await chromium.launch()
  } catch (e) {
    if (!/Executable doesn't exist|does not support/i.test(String(e))) throw e
    return chromium.launch({ channel: 'chrome' })
  }
}

/** Runs every fixture inside a module Web Worker in headless Chromium; returns its canonical JSON. */
export async function runBrowser(inputs: ParityInput[]): Promise<string> {
  const code = await bundle('./browser/worker.ts', 'browser')
  const browser = await launch()
  try {
    const page = await browser.newPage()
    await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>parity</title>' }))
    await page.goto(`${ORIGIN}/`)
    const result = await page.evaluate(
      ({ code, inputs }) =>
        new Promise<{ ok: boolean; json?: string; error?: string }>((resolve) => {
          const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
          const worker = new Worker(url, { type: 'module' })
          // pdf.js also posts its own { sourceName: 'worker', action: 'ready' } from inside the worker.
          worker.onmessage = (e) => {
            if (e.data?.type === 'parity') resolve(e.data)
          }
          worker.onerror = (e) => resolve({ ok: false, error: `${e.message} (${e.filename}:${e.lineno})` })
          worker.postMessage(inputs)
        }),
      { code, inputs },
    )
    if (!result.ok || result.json === undefined) throw new Error(`browser worker failed: ${result.error}`)
    return result.json
  } finally {
    await browser.close()
  }
}
