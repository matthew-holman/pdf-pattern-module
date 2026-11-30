import { createHash } from 'node:crypto'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { Sha256 } from '../src/sha256.js'

const hex = (chunks: Uint8Array[]) => {
  const h = new Sha256()
  for (const c of chunks) h.update(c)
  return h.digestHex()
}
const enc = (s: string) => new TextEncoder().encode(s)

describe('Sha256', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(hex([])).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(hex([enc('abc')])).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hex([enc('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')])).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
    expect(hex([new Uint8Array(1_000_000).fill(0x61)])).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0')
  })

  it('matches node:crypto at every padding boundary', () => {
    for (const n of [1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129]) {
      const data = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 255)
      expect(hex([data]), `length ${n}`).toBe(createHash('sha256').update(data).digest('hex'))
    }
  })

  it('gives the same digest however the input is chunked', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 2000 }), fc.array(fc.nat({ max: 300 }), { maxLength: 20 }), (data, cuts) => {
        const chunks: Uint8Array[] = []
        let at = 0
        for (const c of cuts) {
          chunks.push(data.subarray(at, Math.min(data.length, at + c)))
          at = Math.min(data.length, at + c)
        }
        chunks.push(data.subarray(at))
        expect(hex(chunks)).toBe(createHash('sha256').update(data).digest('hex'))
      }),
    )
  })

  it('refuses updates after the digest', () => {
    const h = new Sha256()
    h.digestHex()
    expect(() => h.update(new Uint8Array(1))).toThrow()
  })
})
