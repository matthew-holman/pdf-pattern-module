import {
  currentRules,
  type AnalysisResult,
  type LayerClassification,
  type PdfReader,
  type PlanResult,
  type PrintSelection,
  type Rules,
  type SheetCountResult,
} from '@sewprinty/pattern-core'
import { memoryByteSource } from '@sewprinty/pattern-pdfjs'

export interface ExpectedCase {
  selection: PrintSelection
  /** countSheets: the count, or the validation errors. */
  count: SheetCountResult
  /** planPrint: the plan, or the same validation errors. */
  plan: PlanResult
}

/** The shape of every fixture's expected.json. */
export interface Review {
  /** 'confirmed' = written by a person; 'heuristic' = suggestClassification's output. */
  classification: 'confirmed' | 'heuristic'
  /** A person has checked every value in this file against docs/rules.md and the PDF. */
  reviewed: boolean
}

export interface Expected {
  /** Missing in older files: treated as confirmed and reviewed. */
  review?: Review
  analysis: AnalysisResult
  /** Correct classification; null when analysis fails. */
  classification: LayerClassification | null
  cases: ExpectedCase[]
}

export interface FixtureOutput {
  analysis: AnalysisResult
  suggestion: LayerClassification | null
  cases: { count: SheetCountResult; plan: PlanResult }[]
}

/**
 * Everything a runtime must reproduce byte for byte for one fixture. Pure apart from
 * the injected reader, so the same function runs in Node, a Web Worker and workerd.
 */
export async function runFixture(
  bytes: Uint8Array,
  inputs: Pick<Expected, 'cases'>,
  reader: PdfReader,
  rules: Rules = currentRules,
): Promise<FixtureOutput> {
  const analysis = await rules.analysePdf(memoryByteSource(bytes), reader)
  if (!analysis.ok) return { analysis, suggestion: null, cases: [] }
  const facts = analysis.facts
  return {
    analysis,
    suggestion: rules.suggestClassification(facts),
    cases: inputs.cases.map((c) => {
      return { count: rules.countSheets(facts, c.selection), plan: rules.planPrint(facts, c.selection) }
    }),
  }
}

export interface ClassificationScore {
  layers: number
  correct: number
  /** size ↔ shared confusions: the launch target is zero. */
  sizeSharedSwaps: string[]
}

export function scoreClassification(suggested: LayerClassification, correct: LayerClassification): ClassificationScore {
  const kindOf = (c: LayerClassification) => {
    const m = new Map<string, string>()
    c.sizeLayerIds.forEach((id) => m.set(id, 'size'))
    c.sharedLayerIds.forEach((id) => m.set(id, 'shared'))
    c.ignoredLayerIds.forEach((id) => m.set(id, 'ignored'))
    return m
  }
  const s = kindOf(suggested)
  const k = kindOf(correct)
  let correctCount = 0
  const swaps: string[] = []
  for (const [id, kind] of k) {
    const got = s.get(id)
    if (got === kind) correctCount++
    else if ((got === 'size' && kind === 'shared') || (got === 'shared' && kind === 'size')) swaps.push(id)
  }
  return { layers: k.size, correct: correctCount, sizeSharedSwaps: swaps }
}
