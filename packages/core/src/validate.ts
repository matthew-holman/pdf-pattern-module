import { majorOf } from './version.js'
import type {
  PdfFacts,
  PrintSelection,
  RulesVersion,
  SelectionError,
  SelectionErrorCode,
  SelectionLimits,
  ValidationResult,
} from './types.js'

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

/** Structural check for JSON arriving from the network (decisions.md D-5). */
export function isWellFormedSelection(s: unknown): s is PrintSelection {
  if (s === null || typeof s !== 'object') return false
  const sel = s as Record<string, unknown>
  const c = sel.classification as Record<string, unknown> | null | undefined
  return (
    typeof sel.uploadId === 'string' &&
    c !== null &&
    typeof c === 'object' &&
    isStringArray(c.sizeLayerIds) &&
    isStringArray(c.sharedLayerIds) &&
    isStringArray(c.ignoredLayerIds) &&
    isStringArray(sel.selectedSizeLayerIds) &&
    (sel.sheetSplit === 'together' || sel.sheetSplit === 'per_size') &&
    typeof sel.copies === 'number'
  )
}

/** Collects offending layer ids per code, in first-seen order, one error per code. */
class Errors {
  private readonly order: SelectionErrorCode[] = []
  private readonly ids = new Map<SelectionErrorCode, string[]>()

  add(code: SelectionErrorCode, layerId?: string): void {
    let list = this.ids.get(code)
    if (!list) {
      list = []
      this.ids.set(code, list)
      this.order.push(code)
    }
    if (layerId !== undefined && !list.includes(layerId)) list.push(layerId)
  }

  result(): ValidationResult {
    if (this.order.length === 0) return { ok: true }
    const errors: SelectionError[] = this.order.map((code) => {
      const layerIds = this.ids.get(code) ?? []
      return layerIds.length ? { code, layerIds } : { code }
    })
    return { ok: false, errors }
  }
}

export function validateSelection(
  rulesVersion: RulesVersion,
  facts: PdfFacts,
  selection: PrintSelection,
  limits?: SelectionLimits,
): ValidationResult {
  if (!isWellFormedSelection(selection)) return { ok: false, errors: [{ code: 'MALFORMED_SELECTION' }] }
  const errors = new Errors()

  // The file is orderable.
  if (facts.blockingErrors.length > 0) errors.add('FILE_NOT_ORDERABLE')

  // Facts produced under the current major.
  if (majorOf(facts.rulesVersion) !== majorOf(rulesVersion)) errors.add('FACTS_OUTDATED')

  // The classification is a partition of the file's layers.
  const fileLayers = new Set(facts.layers.map((l) => l.layerId))
  const { sizeLayerIds, sharedLayerIds, ignoredLayerIds } = selection.classification
  const seen = new Set<string>()
  for (const id of [...sizeLayerIds, ...sharedLayerIds, ...ignoredLayerIds]) {
    if (!fileLayers.has(id)) errors.add('UNKNOWN_LAYER', id)
    if (seen.has(id)) errors.add('DUPLICATE_LAYER', id)
    seen.add(id)
  }
  for (const l of facts.layers) if (!seen.has(l.layerId)) errors.add('UNCLASSIFIED_LAYER', l.layerId)

  // Every selected size is a size layer, listed once.
  const sizes = new Set(sizeLayerIds)
  const selected = new Set<string>()
  for (const id of selection.selectedSizeLayerIds) {
    if (!sizes.has(id)) errors.add('NOT_A_SIZE_LAYER', id)
    if (selected.has(id)) errors.add('DUPLICATE_LAYER', id)
    selected.add(id)
  }
  const validSelected = [...selected].filter((id) => sizes.has(id))

  // A selected size must be drawn on some page (facts from 1.1.0 on; older facts have no pages).
  const unusedLayers = new Set(facts.layers.filter((l) => l.pages?.length === 0).map((l) => l.layerId))
  for (const id of validSelected) if (unusedLayers.has(id)) errors.add('SIZE_LAYER_UNUSED', id)

  // At least one size when the file has size layers.
  if (sizes.size > 0 && validSelected.length === 0) errors.add('NO_SIZE_SELECTED')

  // per_size needs two or more sizes (also rejects per_size without size layers).
  if (selection.sheetSplit === 'per_size' && validSelected.length < 2) errors.add('SPLIT_NEEDS_TWO_SIZES')

  // Copies.
  const max = limits?.maxCopies ?? Number.MAX_SAFE_INTEGER
  if (!Number.isInteger(selection.copies) || selection.copies < 1 || selection.copies > max) {
    errors.add('COPIES_OUT_OF_RANGE')
  }

  return errors.result()
}
