/// <reference lib="webworker" />
/**
 * Parity entry for a real browser Web Worker. Uses the same createPdfjsReader() and
 * analysis the storefront's worker uses; the storefront adds only message wiring on top.
 */
import { runAll, type ParityInput } from '../shared.js'

self.onmessage = async (e: MessageEvent<ParityInput[]>) => {
  try {
    self.postMessage({ type: 'parity', ok: true, json: await runAll(e.data) })
  } catch (err) {
    self.postMessage({ type: 'parity', ok: false, error: String((err as Error)?.stack ?? err) })
  }
}
