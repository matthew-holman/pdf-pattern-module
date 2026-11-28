import * as Comlink from 'comlink'
import type { PatternWorkerApi } from './api.js'

export type { PatternWorkerApi } from './api.js'
export { proxy } from 'comlink'

/**
 * Main-thread client. Pass the module Worker your bundler builds from `./worker.ts`, e.g.
 *   new Worker(new URL('@sewprinty/pattern-browser/worker', import.meta.url), { type: 'module' })
 * Wrap progress callbacks with `proxy(fn)`.
 */
export function connectPatternWorker(worker: Worker): Comlink.Remote<PatternWorkerApi> {
  return Comlink.wrap<PatternWorkerApi>(worker)
}
