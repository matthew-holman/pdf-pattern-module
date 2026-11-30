import { analysePdf as analyseImpl } from './analyse.js'
import { suggestClassification as suggestImpl } from './classify.js'
import { countSheets as countImpl, planPrint as planImpl } from './plan.js'
import { validateSelection as validateImpl } from './validate.js'
import { verifyFacts as verifyImpl } from './verify.js'
import { RULES_VERSION, majorOf } from './version.js'
import type { AnalyseOptions, ByteSource, PdfReader } from './ports.js'
import type {
  AnalysisResult,
  LayerClassification,
  PdfFacts,
  PlanResult,
  PrintSelection,
  RulesVersion,
  SheetCountResult,
  ValidationResult,
  VerificationResult,
} from './types.js'

/** The six functions, bound to one rules version. */
export interface Rules {
  readonly rulesVersion: RulesVersion
  analysePdf(source: ByteSource, reader: PdfReader, options?: AnalyseOptions): Promise<AnalysisResult>
  suggestClassification(facts: PdfFacts): LayerClassification
  validateSelection(facts: PdfFacts, selection: PrintSelection): ValidationResult
  countSheets(facts: PdfFacts, selection: PrintSelection): SheetCountResult
  verifyFacts(stored: PdfFacts, actual: PdfFacts): VerificationResult
  planPrint(facts: PdfFacts, selection: PrintSelection): PlanResult
}

function bind(rulesVersion: RulesVersion): Rules {
  return Object.freeze({
    rulesVersion,
    analysePdf: (source: ByteSource, reader: PdfReader, options?: AnalyseOptions) =>
      analyseImpl(rulesVersion, source, reader, options),
    suggestClassification: (facts: PdfFacts) => suggestImpl(facts),
    validateSelection: (facts: PdfFacts, selection: PrintSelection) => validateImpl(rulesVersion, facts, selection),
    countSheets: (facts: PdfFacts, selection: PrintSelection) => countImpl(rulesVersion, facts, selection),
    verifyFacts: (stored: PdfFacts, actual: PdfFacts) => verifyImpl(stored, actual),
    planPrint: (facts: PdfFacts, selection: PrintSelection) => planImpl(rulesVersion, facts, selection),
  })
}

/** Rules for the current major. When major 2 ships, rules 1.x stay registered here. */
const REGISTRY: ReadonlyMap<number, Rules> = new Map([[majorOf(RULES_VERSION) as number, bind(RULES_VERSION)]])

/**
 * The rules that handle a stored version (same major). Returns null for a major this
 * build does not carry, so the print app can refuse instead of guessing.
 */
export function rulesFor(version: RulesVersion | string): Rules | null {
  const major = majorOf(version)
  return major === null ? null : (REGISTRY.get(major) ?? null)
}

export const currentRules: Rules = REGISTRY.get(majorOf(RULES_VERSION) as number) as Rules
