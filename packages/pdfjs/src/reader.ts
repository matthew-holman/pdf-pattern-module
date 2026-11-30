import type {
  AbortSignalLike,
  ByteSource,
  OpenResult,
  OpenedPdf,
  PdfReader,
  RawOcg,
  RawOcgRef,
  RawOptionalContent,
  RawOrderNode,
} from '@sewprinty/pattern-core'
import { createSha256 } from './sha256.js'

type PdfjsModule = Pick<typeof import('pdfjs-dist'), 'getDocument' | 'PDFDataRangeTransport' | 'VerbosityLevel' | 'OPS'>

/** Range request size (pdf.js's default). Changing it must not change any output. */
const RANGE_CHUNK_BYTES = 65536

let pdfjsPromise: Promise<PdfjsModule> | null = null

/**
 * The one pdf.js setup for every runtime: the legacy build (widest browser support, runs on
 * Node 20.12 and in workerd), parsing in the calling thread. Importing the worker module
 * sets `globalThis.pdfjsWorker`, which makes pdf.js use it in-thread instead of spawning a
 * Worker — in Node, inside a browser Web Worker and in workerd alike.
 */
function loadPdfjs(): Promise<PdfjsModule> {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
  ]).then(([pdfjs]) => pdfjs as unknown as PdfjsModule)
  return pdfjsPromise
}

const ID_RE = /^(\d+)R(\d*)$/

/** pdf.js ids are `12R` (gen 0) or `12R3`; the core wants `{num, gen}`. */
export function parsePdfjsRef(id: string): RawOcgRef | null {
  const m = ID_RE.exec(id)
  if (!m) return null
  return { num: Number(m[1]), gen: m[2] === '' ? 0 : Number(m[2]) }
}

type PdfjsOrder = Array<string | { name: string | null; order: PdfjsOrder }>

function toRawOrder(order: PdfjsOrder): RawOrderNode[] {
  const out: RawOrderNode[] = []
  for (const item of order) {
    if (typeof item === 'string') {
      const ref = parsePdfjsRef(item)
      if (ref) out.push({ kind: 'ref', ref })
    } else {
      out.push({ kind: 'group', label: item.name ?? null, children: toRawOrder(item.order) })
    }
  }
  return out
}

/**
 * pdf.js appends OCGs that /Order omits as a trailing group named null. It never
 * produces null-named groups otherwise (it drops unlabelled sub-arrays), so a trailing
 * null group is always that bucket. The spec builds the tree from /Order alone.
 */
function stripHiddenBucket(order: PdfjsOrder): PdfjsOrder {
  const last = order[order.length - 1]
  return last !== undefined && typeof last !== 'string' && last.name === null ? order.slice(0, -1) : order
}

/**
 * Group ids in one marked-content OC operand as pdf.js reports it:
 * `{type:'OCG', id}`, `{type:'OCMD', id}`, `{type:'OCMD', ids}` or
 * `{type:'OCMD', expression}` (a nested /VE array of operator names and ids).
 */
export function ocOperandIds(data: unknown): string[] {
  if (data === null || typeof data !== 'object') return []
  const d = data as { id?: unknown; ids?: unknown; expression?: unknown }
  const out: string[] = []
  if (typeof d.id === 'string') out.push(d.id)
  if (Array.isArray(d.ids)) for (const x of d.ids) if (typeof x === 'string') out.push(x)
  const walk = (e: unknown): void => {
    if (Array.isArray(e)) e.forEach(walk)
    else if (typeof e === 'string' && ID_RE.test(e)) out.push(e)
  }
  walk(d.expression)
  return out
}

function isPasswordError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'PasswordException'
}

/**
 * The PdfReader over pdf.js. It takes no options on purpose: everything that could change
 * the facts (the pdf.js build, eval off, no font loading, ranged reads) is fixed here, so
 * the storefront, the print app and the parity runners all analyse the same way.
 *
 * In a Web Worker, loading pdf.js's worker module makes it post one message of its own to
 * the page, `{ sourceName: 'worker', targetName: 'main', action: 'ready' }`, and listen on
 * `self` for messages addressed to it. Tag your own messages and ignore that one.
 */
export function createPdfjsReader(): PdfReader {
  return createReaderWithChunkSize(RANGE_CHUNK_BYTES)
}

/** @internal Tests only: proves the range chunk size does not change any output. */
export function createReaderWithChunkSize(rangeChunkSize: number): PdfReader {
  return {
    createSha256,

    async open(source: ByteSource, signal?: AbortSignalLike): Promise<OpenResult> {
      const pdfjs = await loadPdfjs()
      let readFailed = false

      // Feed pdf.js through ranged reads so only the parts it needs are loaded.
      const initialLength = Math.min(source.size, rangeChunkSize)
      // pdf.js transfers (detaches) the buffers it receives, so it always gets its own copy;
      // a ByteSource may return views over memory it still owns.
      const initialData = (await source.read(0, initialLength)).slice()
      const transport = new pdfjs.PDFDataRangeTransport(source.size, initialData)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(transport as any).requestDataRange = (begin: number, end: number) => {
        if (signal?.aborted || readFailed) return
        source.read(begin, end - begin).then(
          (chunk) => transport.onDataRange(begin, chunk.slice()),
          () => {
            readFailed = true
            void task.destroy()
          },
        )
      }

      const task = pdfjs.getDocument({
        range: transport,
        length: source.size,
        rangeChunkSize,
        disableAutoFetch: true,
        disableStream: true,
        isEvalSupported: false,
        disableFontFace: true,
        useSystemFonts: false,
        stopAtErrors: true,
        verbosity: pdfjs.VerbosityLevel.ERRORS,
      })

      let pdf
      try {
        pdf = await task.promise
      } catch (e) {
        await task.destroy().catch(() => undefined)
        return { ok: false, reason: isPasswordError(e) ? 'ENCRYPTED' : 'DAMAGED' }
      }

      let permissions: number[] | null
      try {
        permissions = await pdf.getPermissions()
      } catch {
        await task.destroy().catch(() => undefined)
        return { ok: false, reason: 'DAMAGED' }
      }

      const doc: OpenedPdf = {
        pageCount: pdf.numPages,
        permissionsRestricted: permissions !== null,

        async getPageGeometry(pageNumber) {
          const page = await pdf.getPage(pageNumber)
          const [x1, y1, x2, y2] = page.view as [number, number, number, number]
          const geometry = { box: [x1, y1, x2, y2] as const, rotate: page.rotate, userUnit: page.userUnit }
          page.cleanup()
          return geometry
        },

        async getLayerUsage(pageNumber) {
          // The 'print' operator list: page content, forms, images and printable annotations.
          const page = await pdf.getPage(pageNumber)
          const ops = await page.getOperatorList({ intent: 'print' })
          const refs: RawOcgRef[] = []
          ops.fnArray.forEach((fn, i) => {
            if (fn !== pdfjs.OPS.beginMarkedContentProps) return
            const args = ops.argsArray[i] as unknown[] | undefined
            if (args?.[0] !== 'OC') return
            for (const id of ocOperandIds(args[1])) {
              const ref = parsePdfjsRef(id)
              if (ref) refs.push(ref)
            }
          })
          page.cleanup()
          return refs
        },

        async getOptionalContent(): Promise<RawOptionalContent | null> {
          // 'any' applies only /BaseState, /ON and /OFF — not /Usage (decisions.md D-11).
          const config = await pdf.getOptionalContentConfig({ intent: 'any' })
          const groupsObj = config.getGroups() as Record<string, { name: string | null; visible: boolean }> | null
          if (!groupsObj) return null
          const groups: RawOcg[] = []
          for (const [id, g] of Object.entries(groupsObj)) {
            const ref = parsePdfjsRef(id)
            if (ref) groups.push({ ref, name: g.name ?? '', visible: g.visible })
          }
          if (groups.length === 0) return null
          const order = config.getOrder() as PdfjsOrder | null
          return { groups, order: order ? toRawOrder(stripHiddenBucket(order)) : null }
        },

        async close() {
          await task.destroy()
        },
      }
      return { ok: true, doc }
    },
  }
}
