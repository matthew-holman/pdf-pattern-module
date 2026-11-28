import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { currentRules, type LayerClassification, type PdfFacts, type PrintSelection } from '@sewprinty/pattern-core'
import { byteSourceFromBytes, createPdfjsReader } from '@sewprinty/pattern-pdfjs'
import { FIXTURE_SPECS, STANDARD_SETTINGS } from './cases.js'
import { CORPUS_DIR } from './corpus.js'
import type { Expected } from './golden.js'

function idsByName(facts: PdfFacts, names: string[], fixture: string): string[] {
  return names.map((n) => {
    const hit = facts.layers.find((l) => l.name === n)
    if (!hit) throw new Error(`${fixture}: no layer named ${JSON.stringify(n)}`)
    return hit.layerId
  })
}

/**
 * Writes expected.json from the current implementation. Only for bootstrapping
 * generated fixtures: every recorded value must be reviewed against docs/rules.md.
 */
export async function recordExpected(names: string[]): Promise<void> {
  const reader = createPdfjsReader()
  for (const name of names) {
    const dir = join(CORPUS_DIR, name)
    const bytes = new Uint8Array(await readFile(join(dir, 'file.pdf')))
    const analysis = await currentRules.analysePdf(byteSourceFromBytes(bytes), reader)
    const spec = FIXTURE_SPECS[name] ?? {}
    const expected: Expected = { analysis, classification: null, cases: [] }
    if (analysis.ok && spec.classification) {
      const f = analysis.facts
      const classification: LayerClassification = {
        sizeLayerIds: idsByName(f, spec.classification.size, name),
        sharedLayerIds: idsByName(f, spec.classification.shared, name),
        ignoredLayerIds: idsByName(f, spec.classification.ignored, name),
      }
      expected.classification = classification
      expected.cases = (spec.cases ?? []).map((c, i) => {
        const selection: PrintSelection = {
          uploadId: `fixture-${name}-${i + 1}`,
          classification,
          selectedSizeLayerIds: idsByName(f, c.sizes, name),
          sheetSplit: c.sheetSplit,
          copies: c.copies,
        }
        const price = currentRules.priceLine(f, selection, STANDARD_SETTINGS)
        const plan = price.ok ? currentRules.planPrint(f, selection) : null
        return { selection, settings: STANDARD_SETTINGS, price, plan }
      })
    }
    await writeFile(join(dir, 'expected.json'), JSON.stringify(expected, null, 2) + '\n')
    console.log(`recorded ${name}/expected.json`)
  }
}
