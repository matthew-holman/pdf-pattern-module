/**
 * Ports: the only way runtime capabilities reach the core.
 * Nothing here references DOM or Node types.
 */

/** Random-access bytes. Browser: File.slice(); Node: FileHandle.read; backend: R2 ranges. */
export interface ByteSource {
  readonly size: number
  /** Must return exactly `min(length, size - offset)` bytes. */
  read(offset: number, length: number): Promise<Uint8Array>
}

/** Structural subset of AbortSignal, so the core needs no DOM types. */
export interface AbortSignalLike {
  readonly aborted: boolean
}

export interface AnalyseProgress {
  phase: 'pages' | 'hash'
  done: number
  total: number
}

export interface AnalyseOptions {
  /** Admin upload limit; larger files fail fast with FILE_TOO_LARGE. */
  maxBytes?: number
  onProgress?: (p: AnalyseProgress) => void
  /** The customer drops a different file. */
  signal?: AbortSignalLike
}

/** Box in PDF points: [x1, y1, x2, y2]. */
export type PdfBox = readonly [number, number, number, number]

export interface RawPageGeometry {
  /** Effective box: CropBox clipped to MediaBox (MediaBox when there is no CropBox). */
  box: PdfBox
  /** /Rotate as stored (any multiple of 90, may be negative). */
  rotate: number
  /** /UserUnit, default 1. */
  userUnit: number
}

export interface RawOcgRef {
  num: number
  gen: number
}

export interface RawOcg {
  ref: RawOcgRef
  /** Decoded /Name (not yet normalised). Missing name → ''. */
  name: string
  /** From the default configuration's /BaseState, /ON and /OFF only. */
  visible: boolean
}

export type RawOrderNode =
  | { kind: 'ref'; ref: RawOcgRef }
  | { kind: 'group'; label: string | null; children: RawOrderNode[] }

export interface RawOptionalContent {
  /** In /OCGs order, without duplicates. */
  groups: RawOcg[]
  /** The default configuration's /Order, or null when absent. */
  order: RawOrderNode[] | null
}

export interface OpenedPdf {
  readonly pageCount: number
  /** Encrypted but opened without a password (owner password only). */
  readonly permissionsRestricted: boolean
  /** 1-based page number. Rejects on a parse failure (→ DAMAGED). */
  getPageGeometry(pageNumber: number): Promise<RawPageGeometry>
  /**
   * The optional content groups this page's content refers to: marked content (also inside
   * form XObjects), XObjects with /OC, printable annotations with /OC; for an OCMD, every
   * group it names. Any order, duplicates allowed. Rejects on a parse failure (→ DAMAGED).
   */
  getLayerUsage(pageNumber: number): Promise<RawOcgRef[]>
  /** null when the document has no optional content. Rejects → DAMAGED. */
  getOptionalContent(): Promise<RawOptionalContent | null>
  close(): Promise<void>
}

export type OpenResult = { ok: true; doc: OpenedPdf } | { ok: false; reason: 'ENCRYPTED' | 'DAMAGED' }

export interface IncrementalHasher {
  update(bytes: Uint8Array): void
  /** Lowercase hex. */
  digestHex(): string
}

/** The PDF library port. The default adapter wraps pdf.js (@sewprinty/pattern-pdfjs). */
export interface PdfReader {
  open(source: ByteSource, signal?: AbortSignalLike): Promise<OpenResult>
  /** Incremental SHA-256 (the core may not use crypto globals). */
  createSha256(): Promise<IncrementalHasher>
}
