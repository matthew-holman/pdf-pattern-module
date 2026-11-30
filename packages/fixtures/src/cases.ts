import type { PricingSettings, SheetSplit } from '@sewprinty/pattern-core'

/**
 * Hand-authored inputs for the generated fixtures, written with layer *names* so they
 * read like what a person confirms in the UI. `record.ts` resolves names to layerIds.
 */
export interface CaseSpec {
  sizes: string[]
  sheetSplit: SheetSplit
  copies: number
}

export interface FixtureSpec {
  /** The correct classification (what the customer should confirm). */
  classification?: { size: string[]; shared: string[]; ignored: string[] }
  cases?: CaseSpec[]
}

export const STANDARD_SETTINGS: PricingSettings = {
  settingsVersion: 3,
  pricePerSheetOre: 8900,
  minimumChargeOre: 14900,
  maxCopies: 20,
  vatRateBasisPoints: 2500,
}

const none = { size: [], shared: [], ignored: [] }
const together = (sizes: string[], copies = 1): CaseSpec => ({ sizes, sheetSplit: 'together', copies })
const perSize = (sizes: string[], copies = 1): CaseSpec => ({ sizes, sheetSplit: 'per_size', copies })

export const FIXTURE_SPECS: Record<string, FixtureSpec> = {
  'nested-size-groups': {
    classification: {
      size: ['W34', 'W36', 'W38', 'Plus 50', 'Plus 52'],
      shared: ['Text & info', 'Grainline'],
      ignored: ['Tiling grid'],
    },
    cases: [together(['W36']), perSize(['W34', 'W38', 'Plus 52'], 2), together(['W34', 'W36', 'W38', 'Plus 50', 'Plus 52'])],
  },
  'flat-size-names': {
    classification: {
      size: ['Size XS', 'S', 'M', '2XL', '38 C cup', 'M tall', 'str. 98/104', 'Storlek 40'],
      shared: ['Notches', 'Trådriktning', 'Context notes', 'Mélange  notes'],
      ignored: ['Print at home tiles'],
    },
    cases: [together(['M']), perSize(['S', 'M'], 3)],
  },
  'layer-page-usage': {
    classification: { size: ['S', 'M'], shared: ['Notes', 'Grain', 'Legend'], ignored: ['Old S'] },
    cases: [perSize(['S', 'M']), together(['S'], 2)],
  },
  'no-layers': { classification: none, cases: [together([], 2)] },
  'a4-home-print': { classification: { size: ['S', 'M'], shared: [], ignored: ['A4 grid'] }, cases: [together(['S'])] },
  'mixed-a0-a4': {
    classification: { size: ['36', '38', '40'], shared: ['Title'], ignored: [] },
    cases: [perSize(['36', '40'])],
  },
  'larger-than-a0': { classification: none, cases: [together([])] },
  rotated: { classification: none, cases: [together([])] },
  'user-unit': { classification: none, cases: [together([])] },
  'cropbox-smaller': { classification: none, cases: [together([], 4)] },
  'encrypted-owner-only': { classification: none, cases: [together([])] },
}
