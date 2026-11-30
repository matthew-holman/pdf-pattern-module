import { pageFacts } from './geometry.js'
import type {
  AbortSignalLike,
  AnalyseOptions,
  ByteSource,
  OpenedPdf,
  PdfReader,
  RawOcgRef,
  RawOptionalContent,
  RawOrderNode,
} from './ports.js'
import type {
  AnalysisErrorCode,
  AnalysisResult,
  FileIssue,
  LayerFacts,
  LayerTreeNode,
  PageFacts,
  RulesVersion,
} from './types.js'

export const HEADER_SCAN_BYTES = 1024
export const HASH_CHUNK_BYTES = 4 * 1024 * 1024

/** Thrown internally to unwind; never escapes analysePdf. */
class Stop {
  constructor(readonly code: AnalysisErrorCode) {}
}

const fail = (code: AnalysisErrorCode): AnalysisResult => ({ ok: false, error: { code } })

function checkAbort(signal: AbortSignalLike | undefined): void {
  if (signal?.aborted) throw new Stop('ABORTED')
}

export function layerIdOf(ref: RawOcgRef): string {
  return `${ref.num}R${ref.gen}`
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] // %PDF-

export function hasPdfHeader(bytes: Uint8Array): boolean {
  outer: for (let i = 0; i + PDF_MAGIC.length <= bytes.length; i++) {
    for (let j = 0; j < PDF_MAGIC.length; j++) if (bytes[i + j] !== PDF_MAGIC[j]) continue outer
    return true
  }
  return false
}

export async function analysePdf(
  rulesVersion: RulesVersion,
  source: ByteSource,
  reader: PdfReader,
  options: AnalyseOptions = {},
): Promise<AnalysisResult> {
  const { signal, onProgress } = options
  let doc: OpenedPdf | null = null
  let hashPromise: Promise<string> | null = null
  let stopped = false
  const hashSignal: AbortSignalLike = {
    get aborted() {
      return stopped || !!signal?.aborted
    },
  }
  try {
    checkAbort(signal)

    // 1. Size limit — no bytes read.
    if (options.maxBytes !== undefined && source.size > options.maxBytes) return fail('FILE_TOO_LARGE')

    // 2. Header.
    const header = source.size === 0 ? new Uint8Array(0) : await source.read(0, Math.min(HEADER_SCAN_BYTES, source.size))
    if (!hasPdfHeader(header)) return fail('NOT_PDF')
    checkAbort(signal)

    // 3. Open.
    // The port reports expected failures as values; a rejection here is a bug and propagates.
    const opened = await reader.open(source, signal)
    checkAbort(signal)
    if (!opened.ok) return fail(opened.reason)
    doc = opened.doc
    if (!Number.isInteger(doc.pageCount) || doc.pageCount < 0) return fail('DAMAGED')
    if (doc.pageCount === 0) return fail('NO_PAGES')

    // 4. Hash, alongside 5–7.
    hashPromise = hashSource(source, reader, hashSignal, onProgress)
    hashPromise.catch(() => undefined) // observed below; avoid an unhandled rejection if 5–7 fail first

    // 5–6. Page geometry and size class.
    const pages: PageFacts[] = []
    const usage = new Map<string, number[]>() // layerId → pages, ascending
    for (let n = 1; n <= doc.pageCount; n++) {
      checkAbort(signal)
      let g
      let used: RawOcgRef[]
      try {
        g = await doc.getPageGeometry(n)
        used = await doc.getLayerUsage(n)
      } catch {
        throw new Stop('DAMAGED')
      }
      pages.push(pageFacts(g))
      for (const id of new Set(used.map(layerIdOf))) {
        const list = usage.get(id)
        if (list) list.push(n)
        else usage.set(id, [n])
      }
      onProgress?.({ phase: 'pages', done: n, total: doc.pageCount })
    }
    checkAbort(signal)

    // 7. Layers.
    let oc: RawOptionalContent | null
    try {
      oc = await doc.getOptionalContent()
    } catch {
      throw new Stop('DAMAGED')
    }
    const { layers, layerTree } = layerFacts(oc, usage)

    const sha256 = await hashPromise
    checkAbort(signal)

    const blockingErrors: FileIssue[] = []
    const oversize = pageNumbersWhere(pages, 'OVERSIZE')
    if (oversize.length) blockingErrors.push({ code: 'PAGE_LARGER_THAN_A0', pages: oversize })
    // The shop prints A0 only: every other size that fits is blocking too (D-18).
    const notA0 = pages.flatMap((p, k) => (p.sizeClass === 'HOME_PRINT' || p.sizeClass === 'OTHER' ? [k + 1] : []))
    if (notA0.length) blockingErrors.push({ code: 'PAGE_NOT_A0', pages: notA0 })

    const warnings: FileIssue[] = []
    if (doc.permissionsRestricted) warnings.push({ code: 'PERMISSIONS_RESTRICTED' })
    const home = pageNumbersWhere(pages, 'HOME_PRINT')
    if (home.length) warnings.push({ code: 'HOME_PRINT_PAGES', pages: home })
    if (layers.length === 0) warnings.push({ code: 'NO_LAYERS' })
    const unused = layers.filter((l) => l.pages?.length === 0).map((l) => l.layerId)
    if (unused.length) warnings.push({ code: 'UNUSED_LAYERS', layerIds: unused })

    return {
      ok: true,
      facts: {
        rulesVersion,
        sha256,
        byteSize: source.size,
        pageCount: pages.length,
        pages,
        layers,
        layerTree,
        warnings,
        blockingErrors,
      },
    }
  } catch (e) {
    if (e instanceof Stop) {
      stopped = true
      if (hashPromise) await hashPromise.catch(() => undefined)
      return fail(e.code)
    }
    throw e
  } finally {
    if (doc) await doc.close().catch(() => undefined)
  }
}

function pageNumbersWhere(pages: PageFacts[], cls: PageFacts['sizeClass']): number[] {
  const out: number[] = []
  pages.forEach((p, i) => {
    if (p.sizeClass === cls) out.push(i + 1)
  })
  return out
}

async function hashSource(
  source: ByteSource,
  reader: PdfReader,
  signal: AbortSignalLike | undefined,
  onProgress: AnalyseOptions['onProgress'],
): Promise<string> {
  const hasher = await reader.createSha256()
  for (let offset = 0; offset < source.size; offset += HASH_CHUNK_BYTES) {
    checkAbort(signal)
    const length = Math.min(HASH_CHUNK_BYTES, source.size - offset)
    let chunk: Uint8Array
    try {
      chunk = await source.read(offset, length)
    } catch {
      throw new Stop('DAMAGED')
    }
    if (chunk.length !== length) throw new Stop('DAMAGED')
    hasher.update(chunk)
    onProgress?.({ phase: 'hash', done: offset + length, total: source.size })
  }
  checkAbort(signal)
  return hasher.digestHex().toLowerCase()
}

export function layerFacts(
  oc: RawOptionalContent | null,
  usage: ReadonlyMap<string, number[]> = new Map(),
): { layers: LayerFacts[]; layerTree: LayerTreeNode[] } {
  if (!oc || oc.groups.length === 0) return { layers: [], layerTree: [] }
  const layers: LayerFacts[] = []
  const known = new Set<string>()
  for (const g of oc.groups) {
    const layerId = layerIdOf(g.ref)
    if (known.has(layerId)) continue
    known.add(layerId)
    layers.push({
      layerId,
      name: (g.name ?? '').normalize('NFC'),
      defaultVisible: g.visible,
      pages: [...(usage.get(layerId) ?? [])],
    })
  }
  const layerTree: LayerTreeNode[] =
    oc.order === null
      ? layers.map((l) => ({ kind: 'layer', layerId: l.layerId }))
      : orderToTree(oc.order, known)
  return { layers, layerTree }
}

function orderToTree(nodes: RawOrderNode[], known: Set<string>): LayerTreeNode[] {
  const out: LayerTreeNode[] = []
  for (const n of nodes) {
    if (n.kind === 'ref') {
      const layerId = layerIdOf(n.ref)
      if (known.has(layerId)) out.push({ kind: 'layer', layerId })
    } else {
      out.push({
        kind: 'group',
        label: n.label === null ? null : n.label.normalize('NFC'),
        children: orderToTree(n.children, known),
      })
    }
  }
  return out
}
