import { validateSelection } from './validate.js'
import type { PdfFacts, PriceResult, PricingSettings, PrintSelection, RulesVersion } from './types.js'

const isNonNegInt = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0

/** Settings come from our own admin store; bad values are a bug, not a customer error. */
export function assertValidSettings(s: PricingSettings): void {
  const bad =
    !isNonNegInt(s.settingsVersion) ||
    !isNonNegInt(s.pricePerSheetOre) ||
    !isNonNegInt(s.minimumChargeOre) ||
    !isNonNegInt(s.vatRateBasisPoints) ||
    !Number.isSafeInteger(s.maxCopies) ||
    s.maxCopies < 1
  if (bad) throw new TypeError(`Invalid PricingSettings: ${JSON.stringify(s)}`)
}

/** VAT contained in a VAT-inclusive amount, rounded half up, integer-only. */
export function vatFromInclusive(totalOre: number, rateBasisPoints: number): number {
  const d = 10_000 + rateBasisPoints
  // round_half_up(total × rate / d) = floor((2 × total × rate + d) / (2 × d))
  return Math.floor((2 * totalOre * rateBasisPoints + d) / (2 * d))
}

export function priceLine(
  rulesVersion: RulesVersion,
  facts: PdfFacts,
  selection: PrintSelection,
  settings: PricingSettings,
): PriceResult {
  assertValidSettings(settings)
  const v = validateSelection(rulesVersion, facts, selection, settings)
  if (!v.ok) return { ok: false, errors: v.errors }

  const perCopyFactor = selection.sheetSplit === 'together' ? 1 : selection.selectedSizeLayerIds.length
  const sheetsPerCopy = facts.pageCount * perCopyFactor
  const sheetsTotal = sheetsPerCopy * selection.copies
  const subtotalOre = sheetsTotal * settings.pricePerSheetOre
  const minimumApplied = subtotalOre < settings.minimumChargeOre
  const totalOre = minimumApplied ? settings.minimumChargeOre : subtotalOre
  if (!Number.isSafeInteger(2 * totalOre * settings.vatRateBasisPoints + 2 * (10_000 + settings.vatRateBasisPoints))) {
    throw new RangeError('Price exceeds safe integer range')
  }
  return {
    ok: true,
    price: {
      rulesVersion,
      settingsVersion: settings.settingsVersion,
      sheetsPerCopy,
      copies: selection.copies,
      sheetsTotal,
      pricePerSheetOre: settings.pricePerSheetOre,
      subtotalOre,
      minimumApplied,
      totalOre,
      vatOre: vatFromInclusive(totalOre, settings.vatRateBasisPoints),
    },
  }
}
