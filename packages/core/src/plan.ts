import { validateSelection } from './validate.js'
import type { PdfFacts, PrintJob, PrintPlan, PrintSelection, RulesVersion } from './types.js'

export const TOGETHER_JOB_KEY = 'together'
export const TOGETHER_JOB_LABEL = 'All selected sizes'

/**
 * Builds the print plan. Precondition: the selection is valid for these facts
 * (callers run validateSelection or priceLine first). Violations throw: they are bugs.
 */
export function planPrint(rulesVersion: RulesVersion, facts: PdfFacts, selection: PrintSelection): PrintPlan {
  const v = validateSelection(rulesVersion, facts, selection)
  if (!v.ok) throw new Error(`planPrint called with an invalid selection: ${JSON.stringify(v.errors)}`)

  const pages = Array.from({ length: facts.pageCount }, (_, i) => i + 1)
  const shared = new Set(selection.classification.sharedLayerIds)
  const selected = new Set(selection.selectedSizeLayerIds)
  const order = facts.layers // PDF layer order for every list (decisions.md D-10)

  const job = (jobKey: string, label: string, on: Set<string>): PrintJob => ({
    jobKey,
    label,
    pages: [...pages],
    layersOn: order.filter((l) => on.has(l.layerId)).map((l) => l.layerId),
    layersOff: order.filter((l) => !on.has(l.layerId)).map((l) => l.layerId),
    sheets: pages.length,
  })

  const jobs: PrintJob[] =
    selection.sheetSplit === 'together'
      ? [job(TOGETHER_JOB_KEY, TOGETHER_JOB_LABEL, new Set([...shared, ...selected]))]
      : order
          .filter((l) => selected.has(l.layerId))
          .map((l) => job(l.layerId, l.name, new Set([...shared, l.layerId])))

  return { rulesVersion, sha256: facts.sha256, copies: selection.copies, jobs }
}
