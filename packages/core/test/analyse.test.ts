import { describe, expect, it } from 'vitest'
import { analysePdf, HASH_CHUNK_BYTES, RULES_VERSION, type ByteSource, type OpenedPdf, type PdfReader, type RawOptionalContent } from '../src/index.js'

const A0_PT: [number, number, number, number] = [0, 0, (841 * 72) / 25.4, (1189 * 72) / 25.4]

function source(size: number, header = '%PDF-1.7'): ByteSource & { reads: [number, number][] } {
  const bytes = new Uint8Array(size)
  bytes.set(new TextEncoder().encode(header).subarray(0, size))
  const reads: [number, number][] = []
  return {
    size,
    reads,
    async read(offset, length) {
      reads.push([offset, length])
      return bytes.slice(offset, Math.min(size, offset + length))
    },
  }
}

function fakeReader(doc: Partial<OpenedPdf> & { oc?: RawOptionalContent | null } = {}, fail?: 'ENCRYPTED' | 'DAMAGED'): PdfReader & { hashed: number[] } {
  const hashed: number[] = []
  return {
    hashed,
    async createSha256() {
      return { update: (b) => void hashed.push(b.length), digestHex: () => 'AB'.repeat(32) }
    },
    async open() {
      if (fail) return { ok: false, reason: fail }
      return {
        ok: true,
        doc: {
          pageCount: 2,
          permissionsRestricted: false,
          getPageGeometry: async () => ({ box: A0_PT, rotate: 0, userUnit: 1 }),
          getLayerUsage: async () => [],
          getOptionalContent: async () => doc.oc ?? null,
          close: async () => undefined,
          ...doc,
        },
      }
    },
  }
}

describe('analysePdf', () => {
  it('rejects a file over maxBytes without reading any bytes', async () => {
    const src = source(5000)
    expect(await analysePdf(src, fakeReader(), { maxBytes: 4999 })).toEqual({ ok: false, error: { code: 'FILE_TOO_LARGE' } })
    expect(src.reads).toEqual([])
  })

  it('looks for %PDF- within the first 1,024 bytes only', async () => {
    const late = source(4096)
    const bytes = new Uint8Array(4096)
    bytes.set(new TextEncoder().encode('%PDF-'), 1019) // ends exactly at byte 1024: found
    late.read = async (o, l) => bytes.slice(o, o + l)
    expect((await analysePdf(late, fakeReader())).ok).toBe(true)
    bytes.fill(0)
    bytes.set(new TextEncoder().encode('%PDF-'), 1020)
    expect(await analysePdf(late, fakeReader())).toEqual({ ok: false, error: { code: 'NOT_PDF' } })
    expect(await analysePdf(source(0), fakeReader())).toEqual({ ok: false, error: { code: 'NOT_PDF' } })
  })

  it('maps reader outcomes to codes', async () => {
    expect(await analysePdf(source(100), fakeReader({}, 'ENCRYPTED'))).toEqual({ ok: false, error: { code: 'ENCRYPTED' } })
    expect(await analysePdf(source(100), fakeReader({ pageCount: 0 }))).toEqual({ ok: false, error: { code: 'NO_PAGES' } })
    const broken = fakeReader({ getPageGeometry: async () => Promise.reject(new Error('bad xref')) })
    expect(await analysePdf(source(100), broken)).toEqual({ ok: false, error: { code: 'DAMAGED' } })
  })

  it('lets a throwing reader propagate (a bug, not a damaged file)', async () => {
    const r = fakeReader()
    r.open = async () => {
      throw new Error('adapter bug')
    }
    await expect(analysePdf(source(100), r)).rejects.toThrow('adapter bug')
  })

  it('hashes in 4 MiB chunks and lowercases the digest', async () => {
    const size = HASH_CHUNK_BYTES * 2 + 10
    const reader = fakeReader()
    const r = await analysePdf(source(size), reader)
    expect(reader.hashed).toEqual([HASH_CHUNK_BYTES, HASH_CHUNK_BYTES, 10])
    expect(r.ok && r.facts.sha256).toBe('ab'.repeat(32))
  })

  it('stops on abort between pages', async () => {
    const signal = { aborted: false }
    const reader = fakeReader({
      pageCount: 5,
      getPageGeometry: async (n) => {
        if (n === 2) signal.aborted = true
        return { box: A0_PT, rotate: 0, userUnit: 1 }
      },
    })
    expect(await analysePdf(source(100), reader, { signal })).toEqual({ ok: false, error: { code: 'ABORTED' } })
  })

  it('reports progress and builds facts with issues in rule order', async () => {
    const events: string[] = []
    const reader = fakeReader({
      permissionsRestricted: true,
      getPageGeometry: async (n) => ({ box: n === 1 ? [0, 0, 595.276, 841.89] : [0, 0, 5000, 5000], rotate: -90, userUnit: 1 }),
      // page 2 uses 3R1 twice and an OCG that is not in /OCGs (dropped); 7R0 is used nowhere
      getLayerUsage: async (n) => (n === 2 ? [{ num: 3, gen: 1 }, { num: 3, gen: 1 }, { num: 99, gen: 0 }] : []),
      oc: {
        groups: [
          { ref: { num: 7, gen: 0 }, name: 'Café', visible: false },
          { ref: { num: 3, gen: 1 }, name: ' M ', visible: true },
        ],
        order: [{ kind: 'group', label: null, children: [{ kind: 'ref', ref: { num: 3, gen: 1 } }, { kind: 'ref', ref: { num: 99, gen: 0 } }] }],
      },
    })
    const r = await analysePdf(source(100), reader, { onProgress: (p) => events.push(`${p.phase}:${p.done}/${p.total}`) })
    expect(events).toContain('pages:2/2')
    expect(events).toContain('hash:100/100')
    expect(r).toEqual({
      ok: true,
      facts: {
        rulesVersion: RULES_VERSION,
        sha256: 'ab'.repeat(32),
        byteSize: 100,
        pageCount: 2,
        pages: [
          { widthTenthMm: 2970, heightTenthMm: 2100, sizeClass: 'HOME_PRINT' },
          { widthTenthMm: 17639, heightTenthMm: 17639, sizeClass: 'OVERSIZE' },
        ],
        layers: [
          { layerId: '7R0', name: 'Café', defaultVisible: false, pages: [] },
          { layerId: '3R1', name: ' M ', defaultVisible: true, pages: [2] },
        ],
        layerTree: [{ kind: 'group', label: null, children: [{ kind: 'layer', layerId: '3R1' }] }],
        warnings: [
          { code: 'PERMISSIONS_RESTRICTED' },
          { code: 'HOME_PRINT_PAGES', pages: [1] },
          { code: 'UNUSED_LAYERS', layerIds: ['7R0'] },
        ],
        blockingErrors: [
          { code: 'PAGE_LARGER_THAN_A0', pages: [2] },
          { code: 'PAGE_NOT_A0', pages: [1] },
        ],
      },
    })
  })
})
