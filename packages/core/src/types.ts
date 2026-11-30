/**
 * The contract between runtimes and the shape stored in the database.
 * Adding an optional field is a minor rules change; anything else is major.
 * Every value is JSON-safe and every number is an integer.
 */

/** Semver of the analysis, classification, validation and planning rules (not of the package). */
export type RulesVersion = `${number}.${number}.${number}`

// ---------------------------------------------------------------- codes

export type BlockingCode = 'PAGE_LARGER_THAN_A0' | 'PAGE_NOT_A0'
export type WarningCode = 'HOME_PRINT_PAGES' | 'NO_LAYERS' | 'PERMISSIONS_RESTRICTED' | 'UNUSED_LAYERS'
/** Codes that can appear inside `PdfFacts.warnings` / `PdfFacts.blockingErrors`. */
export type IssueCode = BlockingCode | WarningCode

/** Codes that stop analysis before any facts exist (rules 1–3, plus cancellation). */
export type AnalysisErrorCode =
  | 'FILE_TOO_LARGE'
  | 'NOT_PDF'
  | 'ENCRYPTED'
  | 'DAMAGED'
  | 'NO_PAGES'
  | 'ABORTED'

export type SelectionErrorCode =
  | 'MALFORMED_SELECTION'
  | 'FILE_NOT_ORDERABLE'
  | 'FACTS_OUTDATED'
  | 'UNKNOWN_LAYER'
  | 'DUPLICATE_LAYER'
  | 'UNCLASSIFIED_LAYER'
  | 'NOT_A_SIZE_LAYER'
  | 'SIZE_LAYER_UNUSED'
  | 'NO_SIZE_SELECTED'
  | 'SPLIT_NEEDS_TWO_SIZES'
  | 'COPIES_OUT_OF_RANGE'

// ---------------------------------------------------------------- facts

/** What the file is. Re-derivable from the bytes alone. */
export interface PdfFacts {
  rulesVersion: RulesVersion
  /** Lowercase hex SHA-256 of the whole file. */
  sha256: string
  byteSize: number
  pageCount: number
  /** index = page number − 1 */
  pages: PageFacts[]
  /** In the PDF's declared (/OCGs) order. */
  layers: LayerFacts[]
  /** The /Order tree, for grouping in the UI. */
  layerTree: LayerTreeNode[]
  warnings: FileIssue[]
  /** Non-empty = cannot be ordered. */
  blockingErrors: FileIssue[]
}

/**
 * A0: within 2 mm of 841 × 1,189 mm, either way up — the only size the shop prints.
 * OVERSIZE: larger than that. HOME_PRINT: A4 or US Letter (±3 mm). OTHER: any other size.
 */
export type SizeClass = 'A0' | 'HOME_PRINT' | 'OTHER' | 'OVERSIZE'

export interface PageFacts {
  /** After CropBox, /Rotate and UserUnit. */
  widthTenthMm: number
  heightTenthMm: number
  sizeClass: SizeClass
}

export interface LayerFacts {
  /** `<num>R<gen>`, e.g. `12R0`. */
  layerId: string
  /** As stored in the PDF, NFC-normalised. */
  name: string
  defaultVisible: boolean
  /**
   * Since rules 1.1.0: the 1-based pages, ascending, whose content draws anything in this
   * layer (directly, inside forms or images, or on printable annotations; an OCMD counts
   * for every group it names). `[]` = drawn on no page. Absent in facts from rules 1.0.x.
   */
  pages?: number[]
}

export type LayerTreeNode =
  | { kind: 'layer'; layerId: string }
  | { kind: 'group'; label: string | null; children: LayerTreeNode[] }

export interface FileIssue {
  code: IssueCode
  pages?: number[]
  layerIds?: string[]
}

// ---------------------------------------------------------------- suggestion & choice

/** What we suggest (heuristic) — or, once confirmed, what the customer said. */
export interface LayerClassification {
  /** One entry per pattern size. */
  sizeLayerIds: string[]
  /** Printed on every sheet. */
  sharedLayerIds: string[]
  /** Never printed (e.g. a home-print tiling grid). */
  ignoredLayerIds: string[]
}

export type SheetSplit = 'together' | 'per_size'

/** What the customer chose. The only thing the browser sends. */
export interface PrintSelection {
  uploadId: string
  /** As confirmed by the customer. */
  classification: LayerClassification
  selectedSizeLayerIds: string[]
  sheetSplit: SheetSplit
  /** Positive integer; the shop sets and checks the maximum. */
  copies: number
}

// ---------------------------------------------------------------- validation

export interface SelectionError {
  code: SelectionErrorCode
  layerIds?: string[]
}

export type ValidationResult = { ok: true } | { ok: false; errors: SelectionError[] }

// ---------------------------------------------------------------- analysis result

export interface AnalysisError {
  code: AnalysisErrorCode
}

export type AnalysisResult = { ok: true; facts: PdfFacts } | { ok: false; error: AnalysisError }

// ---------------------------------------------------------------- verification

export type MismatchField =
  | 'rulesVersion'
  | 'sha256'
  | 'byteSize'
  | 'pageCount'
  | 'pages'
  | 'layers'
  | 'layerTree'
  | 'warnings'
  | 'blockingErrors'

export interface Mismatch {
  field: MismatchField
  stored: unknown
  actual: unknown
}

export type VerificationResult = { ok: true } | { ok: false; mismatches: Mismatch[] }

// ---------------------------------------------------------------- print plan

export interface PrintPlan {
  rulesVersion: RulesVersion
  sha256: string
  copies: number
  /** Σ job.sheets */
  sheetsPerCopy: number
  /** sheetsPerCopy × copies; equals countSheets(...).count.sheetsTotal. */
  sheetsTotal: number
  /** together: one job; per_size: one job per selected size. */
  jobs: PrintJob[]
}

export interface PrintJob {
  /** 'together', or the size layer's layerId. */
  jobKey: string
  /** 'All selected sizes', or the size layer's name. */
  label: string
  /** 1-based; every page in rules 1.x. */
  pages: number[]
  /** Shared layers + this job's size layers. */
  layersOn: string[]
  /** Every other layer, including ignored and unselected sizes. */
  layersOff: string[]
  /** pages.length */
  sheets: number
}

/** How much printing a valid selection is. The shop prices and ships from this. */
export interface SheetCount {
  rulesVersion: RulesVersion
  /** pageCount × (1, or the number of selected sizes when each has its own sheets). */
  sheetsPerCopy: number
  copies: number
  /** sheetsPerCopy × copies */
  sheetsTotal: number
}

export type SheetCountResult = { ok: true; count: SheetCount } | { ok: false; errors: SelectionError[] }

export type PlanResult = { ok: true; plan: PrintPlan } | { ok: false; errors: SelectionError[] }
