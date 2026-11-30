/**
 * The contract between runtimes and the shape stored in the database.
 * Adding an optional field is a minor rules change; anything else is major.
 * Every value is JSON-safe and every number is an integer.
 */

/** Semver of the analysis + pricing rules (not of the package). */
export type RulesVersion = `${number}.${number}.${number}`

// ---------------------------------------------------------------- codes

export type BlockingCode = 'PAGE_LARGER_THAN_A0'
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

export type SizeClass = 'A0_FIT' | 'HOME_PRINT' | 'OVERSIZE'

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
  /** Integer, 1 to settings.maxCopies. */
  copies: number
}

// ---------------------------------------------------------------- pricing

export interface PricingSettings {
  /** Increments on every admin change. */
  settingsVersion: number
  /** Including VAT. */
  pricePerSheetOre: number
  /** Per print line, including VAT. */
  minimumChargeOre: number
  maxCopies: number
  /** 2500 = 25 %. */
  vatRateBasisPoints: number
}

export interface PriceBreakdown {
  rulesVersion: RulesVersion
  settingsVersion: number
  sheetsPerCopy: number
  copies: number
  /** sheetsPerCopy × copies; also drives shipping. */
  sheetsTotal: number
  pricePerSheetOre: number
  /** sheetsTotal × pricePerSheetOre */
  subtotalOre: number
  minimumApplied: boolean
  /** max(subtotal, minimum), including VAT. */
  totalOre: number
  /** VAT part of totalOre. */
  vatOre: number
}

export interface SelectionError {
  code: SelectionErrorCode
  layerIds?: string[]
}

export type ValidationResult = { ok: true } | { ok: false; errors: SelectionError[] }

export type PriceResult = { ok: true; price: PriceBreakdown } | { ok: false; errors: SelectionError[] }

/** Only the part of PricingSettings that validation needs. */
export interface SelectionLimits {
  maxCopies: number
}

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
