import { describe, expect, it } from 'vitest'
import { canonicalJson } from '@sewprinty/pattern-core'
import { createPdfjsReader } from '@sewprinty/pattern-pdfjs'
import { createReaderWithChunkSize } from '../../pdfjs/src/reader.js'
import { listFixtures, loadFixture } from '../src/corpus.js'
import { runFixture, scoreClassification } from '../src/golden.js'

const reader = createPdfjsReader()
const names = await listFixtures()
const scores: Record<string, string> = {}
const unreviewed: string[] = []

describe.each(names)('fixture %s', (name) => {
  it('matches expected.json byte for byte', async () => {
    const { bytes, expected } = await loadFixture(name)
    const out = await runFixture(bytes, expected, reader)

    expect(canonicalJson(out.analysis)).toBe(canonicalJson(expected.analysis))
    out.cases.forEach((c, i) => {
      const e = expected.cases[i]!
      expect(canonicalJson(c.price)).toBe(canonicalJson(e.price))
      expect(canonicalJson(c.plan)).toBe(canonicalJson(e.plan))
      // Sheets invariant: what is printed is what is charged.
      if (c.price.ok && c.plan) {
        expect(c.plan.jobs.reduce((n, j) => n + j.sheets, 0) * c.plan.copies).toBe(c.price.price.sheetsTotal)
      }
    })

    if (expected.review && !expected.review.reviewed) unreviewed.push(name)

    // A heuristic-recorded classification scores 100 % by construction: only confirmed ones count.
    if (out.suggestion && expected.classification && expected.review?.classification !== 'heuristic') {
      const s = scoreClassification(out.suggestion, expected.classification)
      scores[name] = `${s.correct}/${s.layers}`
      expect(s.sizeSharedSwaps, 'size ↔ shared confusion').toEqual([])
    }
  })

  it('is deterministic across repeated runs', async () => {
    const { bytes, expected } = await loadFixture(name)
    const a = canonicalJson(await runFixture(bytes, expected, reader))
    const b = canonicalJson(await runFixture(bytes, expected, createReaderWithChunkSize(1024)))
    expect(b).toBe(a)
  })
})

describe('heuristic accuracy', () => {
  it('reports layers classified correctly per fixture', () => {
    console.log('classification accuracy (confirmed classifications only):', scores)
    if (unreviewed.length) {
      console.log(`unreviewed fixtures (regression guards only, not checked against the rules): ${unreviewed.sort().join(', ')}`)
    }
  })
})
