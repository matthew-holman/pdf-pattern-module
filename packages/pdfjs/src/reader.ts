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

/** The slice of the pdfjs-dist module this adapter uses (legacy or modern build). */
export type PdfjsModule = Pick<typeof import('pdfjs-dist'), 'getDocument' | 'PDFDataRangeTransport' | 'VerbosityLevel'>

export interface PdfjsReaderOptions {
  /** Injected pdf.js build. Default: `pdfjs-dist/legacy/build/pdf.mjs` (Node, fake worker). */
  pdfjs?: PdfjsModule | (() => Promise<PdfjsModule>)
  /** Range request size. pdf.js default is 64 KiB. */
  rangeChunkSize?: number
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

function isPasswordError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'PasswordException'
}

export function createPdfjsReader(options: PdfjsReaderOptions = {}): PdfReader {
  let modulePromise: Promise<PdfjsModule> | null = null
  const loadPdfjs = (): Promise<PdfjsModule> => {
    if (!modulePromise) {
      const p = options.pdfjs
      modulePromise =
        typeof p === 'function'
          ? p()
          : p
            ? Promise.resolve(p)
            : (import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<PdfjsModule>)
    }
    return modulePromise
  }

  return {
    createSha256,

    async open(source: ByteSource, signal?: AbortSignalLike): Promise<OpenResult> {
      const pdfjs = await loadPdfjs()
      let readFailed = false

      // Feed pdf.js through ranged reads so only the parts it needs are loaded.
      const initialLength = Math.min(source.size, options.rangeChunkSize ?? 65536)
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
        rangeChunkSize: options.rangeChunkSize ?? 65536,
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
