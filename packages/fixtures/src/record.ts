import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  currentRules,
  type LayerClassification,
  type PdfFacts,
  type PrintSelection,
} from '@sewprinty/pattern-core'
import { memoryByteSource, createPdfjsReader } from '@sewprinty/pattern-pdfjs'
import { FIXTURE_SPECS, STANDARD_SETTINGS, type CaseSpec, type FixtureSpec } from './cases.js'
import { CORPUS_DIR, fixturePdfPath, listFixtures } from './corpus.js'
import type { Expected } from './golden.js'

export interface RecordOptions {
  /** Overwrite an existing expected.json. */
  force?: boolean
  /** Mark the output reviewed: only for the generated fixtures, whose values were hand-checked. */
  reviewed?: boolean
}

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  )

/** Optional hand-written inputs next to a real file: same shape as FIXTURE_SPECS entries. */
async function readFixtureJson(dir: string): Promise<FixtureSpec | null> {
  const p = join(dir, 'fixture.json')
  return (await exists(p)) ? (JSON.parse(await readFile(p, 'utf8')) as FixtureSpec) : null
}

function idsByName(facts: PdfFacts, names: string[], fixture: string): string[] {
  return names.map((n) => {
    const hit = facts.layers.find((l) => l.name === n)
    if (!hit) throw new Error(`${fixture}: no layer named ${JSON.stringify(n)}`)
    return hit.layerId
  })
}

/** Standard selections for a file nobody wrote cases for. */
function autoCases(c: LayerClassification): { sizes: string[]; sheetSplit: CaseSpec['sheetSplit']; copies: number }[] {
  const sizes = c.sizeLayerIds
  if (sizes.length === 0) {
    return [
      { sizes: [], sheetSplit: 'together', copies: 1 },
      { sizes: [], sheetSplit: 'together', copies: 3 },
    ]
  }
  const cases: { sizes: string[]; sheetSplit: CaseSpec['sheetSplit']; copies: number }[] = [
    { sizes: [sizes[0]!], sheetSplit: 'together', copies: 1 },
    { sizes: [...sizes], sheetSplit: 'together', copies: 1 },
  ]
  if (sizes.length >= 2) cases.push({ sizes: [sizes[0]!, sizes[sizes.length - 1]!], sheetSplit: 'per_size', copies: 2 })
  return cases
}

/**
 * Writes expected.json for each named fixture (default: every corpus folder without one).
 *
 * Inputs, in order of preference:
 *  1. FIXTURE_SPECS (the generated fixtures),
 *  2. a hand-written fixture.json next to the PDF,
 *  3. automatic: the heuristic's classification and standard selections.
 *
 * Recorded values describe what the code does today, not what is right: until a person
 * has checked them and set "review.reviewed" to true, the fixture only guards against
 * regressions.
 */
export async function recordExpected(names?: string[], options: RecordOptions = {}): Promise<string[]> {
  const reader = createPdfjsReader()
  const targets = names?.length ? names : await listFixtures()
  const written: string[] = []

  for (const name of targets) {
    const dir = join(CORPUS_DIR, name)
    const expectedPath = join(dir, 'expected.json')
    if (!options.force && (await exists(expectedPath))) continue

    let pdfPath: string
    try {
      pdfPath = await fixturePdfPath(name)
    } catch (e) {
      // A full run skips a folder still being filled; a named one must be complete.
      if (names?.length) throw e
      console.warn(`skipped ${name}: ${(e as Error).message}`)
      continue
    }
    const bytes = new Uint8Array(await readFile(pdfPath))
    const analysis = await currentRules.analysePdf(memoryByteSource(bytes), reader)
    const spec = FIXTURE_SPECS[name] ?? (await readFixtureJson(dir))
    const expected: Expected = {
      review: { classification: 'confirmed', reviewed: options.reviewed ?? false },
      analysis,
      classification: null,
      cases: [],
    }

    if (analysis.ok) {
      const f = analysis.facts
      const classification: LayerClassification = spec?.classification
        ? {
            sizeLayerIds: idsByName(f, spec.classification.size, name),
            sharedLayerIds: idsByName(f, spec.classification.shared, name),
            ignoredLayerIds: idsByName(f, spec.classification.ignored, name),
          }
        : currentRules.suggestClassification(f)
      if (!spec?.classification) expected.review!.classification = 'heuristic'
      expected.classification = classification

      const cases = spec?.cases
        ? spec.cases.map((c) => ({ ...c, sizes: idsByName(f, c.sizes, name) }))
        : autoCases(classification)

      expected.cases = cases.map((c, i) => {
        const selection: PrintSelection = {
          uploadId: `fixture-${name}-${i + 1}`,
          classification,
          selectedSizeLayerIds: c.sizes,
          sheetSplit: c.sheetSplit,
          copies: c.copies,
        }
        const price = currentRules.priceLine(f, selection, STANDARD_SETTINGS)
        const plan = price.ok ? currentRules.planPrint(f, selection) : null
        return { selection, settings: STANDARD_SETTINGS, price, plan }
      })
    }

    await writeFile(expectedPath, JSON.stringify(expected, null, 2) + '\n')
    written.push(name)
    console.log(`recorded ${name}/expected.json${expected.review?.reviewed ? '' : '  (unreviewed)'}`)
  }
  return written
}
