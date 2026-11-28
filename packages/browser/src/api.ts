import type {
  AnalyseProgress,
  AnalysisResult,
  LayerClassification,
  PdfFacts,
  PriceResult,
  PricingSettings,
  PrintPlan,
  PrintSelection,
} from '@sewprinty/pattern-core'

/** What the storefront calls through Comlink. Every value crosses postMessage as JSON-safe data. */
export interface PatternWorkerApi {
  /** Analyse a dropped file. A newer call cancels the previous one (it resolves ABORTED). */
  analyse(file: Blob, maxBytes: number, onProgress?: (p: AnalyseProgress) => void): Promise<AnalysisResult>
  suggestClassification(facts: PdfFacts): LayerClassification
  priceLine(facts: PdfFacts, selection: PrintSelection, settings: PricingSettings): PriceResult
  planPrint(facts: PdfFacts, selection: PrintSelection): PrintPlan
  /** First page at screen resolution (never print size), as a PNG blob; null if it cannot render. */
  renderFirstPage(file: Blob, maxCssPixels: number): Promise<Blob | null>
}
