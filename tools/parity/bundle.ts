import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

/** Bundles a parity entry (and pdf.js) into one ES module string for a browser worker or workerd. */
export async function bundle(entry: string, platform: 'browser' | 'neutral'): Promise<string> {
  const result = await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
    bundle: true,
    write: false,
    format: 'esm',
    platform,
    target: 'es2022',
    conditions: ['source', 'worker', 'browser'],
    mainFields: ['browser', 'module', 'main'],
    // pdf.js references Node built-ins behind `isNodeJS` checks; they are never reached here.
    external: ['fs', 'path', 'url', 'http', 'https', 'zlib', 'stream', 'module', 'canvas', 'path2d', '@napi-rs/canvas'],
    logLevel: 'error',
  })
  return result.outputFiles[0]!.text
}
