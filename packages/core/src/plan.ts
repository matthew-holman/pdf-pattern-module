import { validateSelection } from './validate.js'
import type {
  PdfFacts,
  PlanResult,
  PrintJob,
  PrintPlan,
  PrintSelection,
  RulesVersion,
  SheetCountResult,
} from './types.js'

export const TOGETHER_JOB_KEY = 'together'
export const TOGETHER_JOB_LABEL = 'All selected sizes'

/** The plan for a selection already known to be valid. */
function buildPlan(rulesVersion: RulesVersion, facts: PdfFacts, selection: PrintSelection): PrintPlan {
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

  const sheetsPerCopy = jobs.reduce((n, j) => n + j.sheets, 0)
  return {
    rulesVersion,
    sha256: facts.sha256,
    copies: selection.copies,
    sheetsPerCopy,
    sheetsTotal: sheetsPerCopy * selection.copies,
    jobs,
  }
}

/** Validates the selection, then plans it. Invalid selections return their errors. */
export function planPrint(rulesVersion: RulesVersion, facts: PdfFacts, selection: PrintSelection): PlanResult {
  const v = validateSelection(rulesVersion, facts, selection)
  if (!v.ok) return { ok: false, errors: v.errors }
  return { ok: true, plan: buildPlan(rulesVersion, facts, selection) }
}

/**
 * How many sheets a valid selection prints: what the shop prices and ships by. Counted
 * from the same plan planPrint returns, so what is charged is what is printed.
 */
export function countSheets(rulesVersion: RulesVersion, facts: PdfFacts, selection: PrintSelection): SheetCountResult {
  const v = validateSelection(rulesVersion, facts, selection)
  if (!v.ok) return { ok: false, errors: v.errors }
  const { sheetsPerCopy, copies, sheetsTotal } = buildPlan(rulesVersion, facts, selection)
  return { ok: true, count: { rulesVersion, sheetsPerCopy, copies, sheetsTotal } }
}
