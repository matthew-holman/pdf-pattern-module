import { describe, expect, it } from 'vitest'
import {
  canonicalJson,
  clipBox,
  classifyLayer,
  isSizeName,
  normaliseName,
  planPrint,
  pointsToTenthMm,
  roundHalfAwayFromZero,
  rulesFor,
  sizeClassOf,
  suggestClassification,
  validateSelection,
  countSheets,
  verifyFacts,
  RULES_VERSION,
} from '../src/index.js'
import { FACTS, makeFacts, selection } from './helpers.js'
import type { PlanResult, PrintPlan } from '../src/index.js'

const planOf = (r: PlanResult): PrintPlan => {
  if (!r.ok) throw new Error(`expected a plan, got ${JSON.stringify(r.errors)}`)
  return r.plan
}

describe('geometry', () => {
  it('rounds half away from zero', () => {
    expect(roundHalfAwayFromZero(2.5)).toBe(3)
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3)
    expect(roundHalfAwayFromZero(2.4999)).toBe(2)
  })
  it('converts points × UserUnit to tenths of a mm', () => {
    expect(pointsToTenthMm(612, 1)).toBe(2159) // Letter width 215.9 mm
    expect(pointsToTenthMm(72, 1)).toBe(254)
    expect(pointsToTenthMm(36, 2)).toBe(254)
  })
  it('clips CropBox to MediaBox and falls back on an empty intersection', () => {
    expect(clipBox([0, 0, 100, 100], [-10, 20, 50, 200])).toEqual([0, 20, 50, 100])
    expect(clipBox([0, 0, 100, 100], [200, 200, 300, 300])).toEqual([0, 0, 100, 100])
    expect(clipBox([0, 0, 100, 100], null)).toEqual([0, 0, 100, 100])
  })
  it('classifies sizes with tolerances', () => {
    // A0 within ±2 mm, either way up
    expect(sizeClassOf(8410, 11890)).toBe('A0')
    expect(sizeClassOf(11910, 8430)).toBe('A0')
    expect(sizeClassOf(8390, 11870)).toBe('A0')
    expect(sizeClassOf(8389, 11890)).toBe('OTHER') // 2.1 mm narrow
    expect(sizeClassOf(8410, 11869)).toBe('OTHER')
    expect(sizeClassOf(8431, 11890)).toBe('OVERSIZE')
    expect(sizeClassOf(5940, 8410)).toBe('OTHER') // A1
    expect(sizeClassOf(8410, 6000)).toBe('OTHER') // a part-A0 last page
    expect(sizeClassOf(2130, 2940)).toBe('HOME_PRINT')
    expect(sizeClassOf(2131, 2970)).toBe('OTHER')
    expect(sizeClassOf(2794, 2159)).toBe('HOME_PRINT')
  })
})

describe('classification heuristic', () => {
  it.each([
    ['XS', true], ['2XL', true], ['xxl', true], ['5XL', true], ['6XL', false],
    ['38', true], ['29', false], ['64', true], ['176', true], ['178', false],
    ['S-M', true], ['L-XL', true], ['XXS-XS', true], ['s / m', true], ['M\u2013L', true], ['S-38', false], ['S-', false],
    ['0', true], ['00', true], ['24', true], ['25', false], ['007', false], ['Size 12', true], ['Size 0', true], ['8 tall', true],
    ['98/104', true], ['98 / 104', true], ['30/32', false],
    ['Size M', true], ['Storlek 40', true], ['str. 38', true], ['taille 42', true],
    ['38 C cup', true], ['38c', true], ['38 DD', true], ['M tall', true], ['L petite', true],
    ['Medium', false], ['stretch', false],
  ])('isSizeName(%s) = %s', (name, expected) => {
    expect(isSizeName(normaliseName(name))).toBe(expected)
  })

  it('applies rules in order, whole words only', () => {
    expect(classifyLayer('Small', ['Sizes'])).toBe('size') // group hint
    expect(classifyLayer('Grid', ['Storlekar'])).toBe('size') // group hint wins first
    expect(classifyLayer('Tiling grid', [])).toBe('ignored')
    expect(classifyLayer('A4 sheet marks', [])).toBe('ignored')
    expect(classifyLayer('Print   at home', [])).toBe('ignored') // collapsed whitespace
    expect(classifyLayer('Grainline', [])).toBe('shared')
    expect(classifyLayer('TRÅDRIKTNING', [])).toBe('shared')
    expect(classifyLayer('Context notes', [])).toBe('shared') // falls through, not via "text"
    expect(classifyLayer('Text', [])).toBe('shared')
    expect(classifyLayer('All sizes', [])).toBe('shared')
    expect(classifyLayer('M', [])).toBe('size')
    expect(classifyLayer('Pocket', [])).toBe('shared') // default
    expect(classifyLayer('Strap', ['Str'])).toBe('size')
    expect(classifyLayer('Strap', ['Straps'])).toBe('shared')
  })

  it('keeps PDF order and uses nested group labels', () => {
    const facts = makeFacts(1, ['Text', 'Woman 34', 'Grid', 'Woman 36'], {
      layerTree: [
        { kind: 'layer', layerId: '10R0' },
        { kind: 'group', label: 'Sizes', children: [{ kind: 'group', label: 'Woman', children: [{ kind: 'layer', layerId: '11R0' }, { kind: 'layer', layerId: '13R0' }] }] },
        { kind: 'layer', layerId: '12R0' },
      ],
    })
    expect(suggestClassification(facts)).toEqual({
      sizeLayerIds: ['11R0', '13R0'],
      sharedLayerIds: ['10R0'],
      ignoredLayerIds: ['12R0'],
    })
  })
})

describe('page usage (rules 1.1.0)', () => {
  const withPages = (pagesById: Record<string, number[]>) => ({
    ...FACTS,
    layers: FACTS.layers.map((l) => ({ ...l, pages: pagesById[l.layerId] ?? [1, 2] })),
  })

  it('suggests a layer drawn on no page as ignored, whatever its name', () => {
    expect(suggestClassification(withPages({ '11R0': [] }))).toEqual({
      sizeLayerIds: ['10R0', '12R0'],
      sharedLayerIds: ['13R0'],
      ignoredLayerIds: ['11R0', '14R0'],
    })
  })

  it('rejects selecting a size layer drawn on no page', () => {
    expect(validateSelection(withPages({ '11R0': [] }), selection())).toEqual({
      ok: false,
      errors: [{ code: 'SIZE_LAYER_UNUSED', layerIds: ['11R0'] }],
    })
  })

  it('leaves 1.0.x facts without pages alone', () => {
    expect(FACTS.layers.every((l) => l.pages === undefined)).toBe(true)
    expect(validateSelection(FACTS, selection())).toEqual({ ok: true })
    expect(suggestClassification(FACTS).ignoredLayerIds).toEqual(['14R0'])
  })

  it('verifies 1.0.x facts against 1.1.0 facts on the price/print fields only', () => {
    const actual = { ...withPages({}), rulesVersion: '1.1.0' as const }
    expect(verifyFacts(FACTS, actual)).toEqual({ ok: true })
  })
})

describe('validateSelection', () => {
  const codes = (r: ReturnType<typeof validateSelection>) => (r.ok ? [] : r.errors.map((e) => e.code))

  it('accepts a valid selection', () => {
    expect(validateSelection(FACTS, selection())).toEqual({ ok: true })
  })
  it('returns every failure, in rule order', () => {
    const r = validateSelection(
      { ...FACTS, rulesVersion: '2.0.0', blockingErrors: [{ code: 'PAGE_LARGER_THAN_A0', pages: [1] }] },
      selection({ selectedSizeLayerIds: ['13R0'], sheetSplit: 'per_size', copies: 0 }),
    )
    expect(codes(r)).toEqual([
      'FILE_NOT_ORDERABLE',
      'FACTS_OUTDATED',
      'NOT_A_SIZE_LAYER',
      'NO_SIZE_SELECTED',
      'SPLIT_NEEDS_TWO_SIZES',
      'COPIES_OUT_OF_RANGE',
    ])
  })
  it('requires the classification to be a partition', () => {
    const r = validateSelection(
      FACTS,
      selection({ classification: { sizeLayerIds: ['10R0', '11R0', '99R0'], sharedLayerIds: ['13R0', '11R0'], ignoredLayerIds: [] } }),
    )
    expect(r).toEqual({
      ok: false,
      errors: [
        { code: 'UNKNOWN_LAYER', layerIds: ['99R0'] },
        { code: 'DUPLICATE_LAYER', layerIds: ['11R0'] },
        { code: 'UNCLASSIFIED_LAYER', layerIds: ['12R0', '14R0'] },
      ],
    })
  })
  it('rejects duplicate selected sizes and per_size with one size', () => {
    expect(codes(validateSelection(FACTS, selection({ selectedSizeLayerIds: ['11R0', '11R0'] })))).toEqual(['DUPLICATE_LAYER'])
    expect(codes(validateSelection(FACTS, selection({ sheetSplit: 'per_size' })))).toEqual(['SPLIT_NEEDS_TWO_SIZES'])
  })
  it('handles files without layers', () => {
    const f = makeFacts(1, [])
    const empty = { sizeLayerIds: [], sharedLayerIds: [], ignoredLayerIds: [] }
    expect(validateSelection(f, selection({ classification: empty, selectedSizeLayerIds: [] }))).toEqual({ ok: true })
    expect(codes(validateSelection(f, selection({ classification: empty, selectedSizeLayerIds: [], sheetSplit: 'per_size' })))).toEqual([
      'SPLIT_NEEDS_TWO_SIZES',
    ])
  })
  it('requires copies to be a positive integer (the shop checks the maximum)', () => {
    expect(validateSelection(FACTS, selection({ copies: 500 }))).toEqual({ ok: true })
    for (const copies of [0, -1, 1.5, Number.NaN, Infinity]) {
      expect(codes(validateSelection(FACTS, selection({ copies }))), String(copies)).toEqual(['COPIES_OUT_OF_RANGE'])
    }
  })
  it('rejects malformed network input without throwing', () => {
    const bad = [null, {}, { ...selection(), copies: '2' }, { ...selection(), classification: { sizeLayerIds: 'x' } }, { ...selection(), selectedSizeLayerIds: [1] }]
    for (const b of bad) {
      expect(validateSelection(FACTS, b as never)).toEqual({ ok: false, errors: [{ code: 'MALFORMED_SELECTION' }] })
    }
  })
})

describe('countSheets', () => {
  it('counts pages × (1 or sizes) × copies, with the rules version', () => {
    expect(countSheets(FACTS, selection({ selectedSizeLayerIds: ['10R0', '12R0'], copies: 2 }))).toEqual({
      ok: true,
      count: { rulesVersion: RULES_VERSION, sheetsPerCopy: 2, copies: 2, sheetsTotal: 4 },
    })
    const perSize = countSheets(FACTS, selection({ selectedSizeLayerIds: ['10R0', '11R0', '12R0'], sheetSplit: 'per_size', copies: 3 }))
    expect(perSize.ok && perSize.count.sheetsTotal).toBe(18)
  })
  it('counts a file without layers', () => {
    const empty = { sizeLayerIds: [], sharedLayerIds: [], ignoredLayerIds: [] }
    const r = countSheets(makeFacts(1, []), selection({ classification: empty, selectedSizeLayerIds: [] }))
    expect(r.ok && r.count.sheetsTotal).toBe(1)
  })
  it('returns validation errors instead of a count', () => {
    expect(countSheets(FACTS, selection({ copies: 0 }))).toEqual({ ok: false, errors: [{ code: 'COPIES_OUT_OF_RANGE' }] })
  })
})

describe('verifyFacts', () => {
  it('stops at a hash mismatch', () => {
    expect(verifyFacts(FACTS, { ...FACTS, sha256: 'b'.repeat(64), pageCount: 9 })).toEqual({
      ok: false,
      mismatches: [{ field: 'sha256', stored: FACTS.sha256, actual: 'b'.repeat(64) }],
    })
  })
  it('compares every field under the same version', () => {
    const r = verifyFacts(FACTS, { ...FACTS, warnings: [{ code: 'NO_LAYERS' }], pages: [FACTS.pages[0]!] })
    expect(r.ok ? [] : r.mismatches.map((m) => m.field)).toEqual(['pages', 'warnings'])
  })
  it('compares only price/print fields against a newer minor', () => {
    const newer = { ...FACTS, rulesVersion: '1.1.0' as const, warnings: [{ code: 'NO_LAYERS' as const }], layers: [...FACTS.layers].reverse() }
    expect(verifyFacts(FACTS, newer)).toEqual({ ok: true })
    const r = verifyFacts(FACTS, { ...newer, pageCount: 3 })
    expect(r.ok ? [] : r.mismatches.map((m) => m.field)).toEqual(['pageCount'])
  })
  it('reports a different major or an older actual', () => {
    for (const v of ['2.0.0', '0.9.0'] as const) {
      const r = verifyFacts(FACTS, { ...FACTS, rulesVersion: v })
      expect(r.ok ? [] : r.mismatches.map((m) => m.field)).toEqual(['rulesVersion'])
    }
  })
})

describe('planPrint', () => {
  it('builds one job for together', () => {
    expect(planPrint(FACTS, selection({ selectedSizeLayerIds: ['12R0', '10R0'], copies: 2 }))).toEqual({
      ok: true,
      plan: {
        rulesVersion: RULES_VERSION,
        sha256: FACTS.sha256,
        copies: 2,
        sheetsPerCopy: 2,
        sheetsTotal: 4,
        jobs: [
          { jobKey: 'together', label: 'All selected sizes', pages: [1, 2], layersOn: ['10R0', '12R0', '13R0'], layersOff: ['11R0', '14R0'], sheets: 2 },
        ],
      },
    })
  })
  it('builds one job per size in PDF order for per_size', () => {
    const plan = planOf(planPrint(FACTS, selection({ selectedSizeLayerIds: ['12R0', '10R0'], sheetSplit: 'per_size' })))
    expect(plan.jobs.map((j) => [j.jobKey, j.label, j.layersOn, j.layersOff])).toEqual([
      ['10R0', 'S', ['10R0', '13R0'], ['11R0', '12R0', '14R0']],
      ['12R0', 'L', ['12R0', '13R0'], ['10R0', '11R0', '14R0']],
    ])
  })
  it('returns validation errors instead of a plan', () => {
    expect(planPrint(FACTS, selection({ selectedSizeLayerIds: ['14R0'] }))).toEqual({
      ok: false,
      errors: [{ code: 'NOT_A_SIZE_LAYER', layerIds: ['14R0'] }, { code: 'NO_SIZE_SELECTED' }],
    })
  })
})

describe('rulesFor and serialisation', () => {
  it('returns the current rules for any 1.x and null otherwise', () => {
    expect(rulesFor('1.4.2')?.rulesVersion).toBe(RULES_VERSION)
    expect(rulesFor('2.0.0')).toBeNull()
    expect(rulesFor('nope')).toBeNull()
  })
  it('produces sorted-key canonical JSON', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 1, c: undefined, b: 2 }] })).toBe('{"a":[{"b":2,"d":1}],"b":1}')
  })
  it('round-trips outputs through JSON unchanged', () => {
    const outputs = [FACTS, suggestClassification(FACTS), validateSelection(FACTS, selection()), countSheets(FACTS, selection()), planPrint(FACTS, selection())]
    for (const o of outputs) expect(JSON.parse(JSON.stringify(o))).toEqual(o)
  })
})
