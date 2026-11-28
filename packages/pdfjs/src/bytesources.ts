import type { ByteSource } from '@sewprinty/pattern-core'

/** In-memory bytes (tests, small files). Copies nothing: returns subarray views. */
export function byteSourceFromBytes(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.length,
    async read(offset, length) {
      return bytes.subarray(offset, Math.min(offset + length, bytes.length))
    },
  }
}

/** Structural subset of Blob/File, so this module needs no DOM types. */
export interface BlobLike {
  readonly size: number
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> }
}

/** Browser: reads through File.slice(); the file is never copied into one buffer. */
export function byteSourceFromBlob(blob: BlobLike): ByteSource {
  return {
    size: blob.size,
    async read(offset, length) {
      const end = Math.min(offset + length, blob.size)
      return new Uint8Array(await blob.slice(offset, end).arrayBuffer())
    },
  }
}

/** Structural subset of node:fs/promises FileHandle. */
export interface FileHandleLike {
  read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>
}

/** Node: positional reads from an open FileHandle. `size` from `handle.stat()`. */
export function byteSourceFromFileHandle(handle: FileHandleLike, size: number): ByteSource {
  return {
    size,
    async read(offset, length) {
      const len = Math.max(0, Math.min(length, size - offset))
      const buf = new Uint8Array(len)
      let done = 0
      while (done < len) {
        const { bytesRead } = await handle.read(buf, done, len - done, offset + done)
        if (bytesRead === 0) break
        done += bytesRead
      }
      return done === len ? buf : buf.subarray(0, done)
    },
  }
}

/** Structural subset of a Cloudflare R2 bucket binding. */
export interface R2BucketLike {
  get(key: string, options: { range: { offset: number; length: number } }): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>
}

/** Backend: ranged reads from R2. `size` from `bucket.head(key)`. Untested (decisions.md D-12). */
export function byteSourceFromR2(bucket: R2BucketLike, key: string, size: number): ByteSource {
  return {
    size,
    async read(offset, length) {
      const len = Math.max(0, Math.min(length, size - offset))
      if (len === 0) return new Uint8Array(0)
      const obj = await bucket.get(key, { range: { offset, length: len } })
      if (!obj) throw new Error(`R2 object ${key} disappeared`)
      return new Uint8Array(await obj.arrayBuffer())
    },
  }
}
