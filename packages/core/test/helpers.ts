import type { LayerClassification, PdfFacts, PricingSettings, PrintSelection } from '../src/index.js'

export const SETTINGS: PricingSettings = {
  settingsVersion: 1,
  pricePerSheetOre: 8900,
  minimumChargeOre: 14900,
  maxCopies: 10,
  vatRateBasisPoints: 2500,
}

/** Facts for a file with `pages` A0 pages and the given layer names (ids 10R0, 11R0, …). */
export function makeFacts(pages: number, layerNames: string[], overrides: Partial<PdfFacts> = {}): PdfFacts {
  const layers = layerNames.map((name, i) => ({ layerId: `${10 + i}R0`, name, defaultVisible: true }))
  return {
    rulesVersion: '1.0.0',
    sha256: 'a'.repeat(64),
    byteSize: 1000,
    pageCount: pages,
    pages: Array.from({ length: pages }, () => ({ widthTenthMm: 8410, heightTenthMm: 11890, sizeClass: 'A0_FIT' as const })),
    layers,
    layerTree: layers.map((l) => ({ kind: 'layer' as const, layerId: l.layerId })),
    warnings: layers.length ? [] : [{ code: 'NO_LAYERS' }],
    blockingErrors: [],
    ...overrides,
  }
}

/** Standard file: 2 pages, sizes S/M/L (10–12), shared Text (13), ignored Grid (14). */
export const FACTS = makeFacts(2, ['S', 'M', 'L', 'Text', 'Grid'])
export const CLASSIFICATION: LayerClassification = {
  sizeLayerIds: ['10R0', '11R0', '12R0'],
  sharedLayerIds: ['13R0'],
  ignoredLayerIds: ['14R0'],
}

export function selection(over: Partial<PrintSelection> = {}): PrintSelection {
  return {
    uploadId: 'u1',
    classification: CLASSIFICATION,
    selectedSizeLayerIds: ['11R0'],
    sheetSplit: 'together',
    copies: 1,
    ...over,
  }
}
