import { createSHA256 } from 'hash-wasm'
import type { IncrementalHasher } from '@sewprinty/pattern-core'

/** Incremental SHA-256 via hash-wasm (identical in browsers, Node and workerd). */
export async function createSha256(): Promise<IncrementalHasher> {
  const h = await createSHA256()
  h.init()
  return {
    update: (bytes) => {
      h.update(bytes)
    },
    digestHex: () => h.digest('hex'),
  }
}
