import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { countSheets, planPrint, validateSelection, verifyFacts, type PdfFacts, type PlanResult, type PrintPlan, type PrintSelection } from '../src/index.js'

const planOf = (r: PlanResult): PrintPlan => {
  if (!r.ok) throw new Error(`expected a plan, got ${JSON.stringify(r.errors)}`)
  return r.plan
}
import { makeFacts } from './helpers.js'

/** A file with 1–20 pages and 0–8 layers, plus a valid selection for it. */
const scenario = fc
  .record({
    pages: fc.integer({ min: 1, max: 20 }),
    kinds: fc.array(fc.constantFrom('size', 'shared', 'ignored'), { maxLength: 8 }),
    pick: fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
    perSize: fc.boolean(),
    copies: fc.integer({ min: 1, max: 50 }),
  })
  .map(({ pages, kinds, pick, perSize, copies }) => {
    const facts = makeFacts(pages, kinds.map((k, i) => `${k}-${i}`))
    const ids = facts.layers.map((l) => l.layerId)
    const sizes = ids.filter((_, i) => kinds[i] === 'size')
    let selected = sizes.filter((_, i) => pick[i])
    if (sizes.length && !selected.length) selected = [sizes[0]!]
    const sel: PrintSelection = {
      uploadId: 'u',
      classification: {
        sizeLayerIds: sizes,
        sharedLayerIds: ids.filter((_, i) => kinds[i] === 'shared'),
        ignoredLayerIds: ids.filter((_, i) => kinds[i] === 'ignored'),
      },
      selectedSizeLayerIds: selected,
      sheetSplit: perSize && selected.length >= 2 ? 'per_size' : 'together',
      copies,
    }
    return { facts, sel }
  })

describe('properties', () => {
  it('every generated selection is valid', () => {
    fc.assert(
      fc.property(scenario, ({ facts, sel }) => {
        expect(validateSelection(facts, sel)).toEqual({ ok: true })
      }),
    )
  })

  it('sheets = pages × (1 together, or sizes per size) × copies', () => {
    fc.assert(
      fc.property(scenario, ({ facts, sel }) => {
        const perCopy = facts.pageCount * (sel.sheetSplit === 'together' ? 1 : sel.selectedSizeLayerIds.length)
        const count = countSheets(facts, sel)
        const plan = planOf(planPrint(facts, sel))
        expect(count.ok && count.count.sheetsTotal).toBe(perCopy * sel.copies)
        // what the shop charges for is what is printed
        expect(plan.sheetsTotal).toBe(perCopy * sel.copies)
        expect(plan.jobs.reduce((n, j) => n + j.sheets, 0) * plan.copies).toBe(plan.sheetsTotal)
      }),
    )
  })

  it('sheets are linear in copies', () => {
    fc.assert(
      fc.property(scenario, fc.integer({ min: 1, max: 25 }), ({ facts, sel }, k) => {
        const one = planOf(planPrint(facts, { ...sel, copies: 1 }))
        const many = planOf(planPrint(facts, { ...sel, copies: k }))
        expect(many.sheetsTotal).toBe(one.sheetsTotal * k)
      }),
    )
  })

  it('every job covers every layer once and never prints an ignored one', () => {
    fc.assert(
      fc.property(scenario, ({ facts, sel }) => {
        for (const j of planOf(planPrint(facts, sel)).jobs) {
          expect(new Set([...j.layersOn, ...j.layersOff]).size).toBe(facts.layers.length)
          for (const id of sel.classification.ignoredLayerIds) expect(j.layersOff).toContain(id)
        }
      }),
    )
  })

  it('rejects any classification that is not a partition', () => {
    fc.assert(
      fc.property(
        scenario.filter(({ facts }) => facts.layers.length > 0),
        fc.constantFrom('drop', 'duplicate', 'unknown'),
        fc.nat(),
        ({ facts, sel }, mutation, n) => {
          const c = sel.classification
          const all = [...c.sizeLayerIds, ...c.sharedLayerIds, ...c.ignoredLayerIds]
          const victim = all[n % all.length]!
          const strip = (xs: string[]) => xs.filter((x) => x !== victim)
          const broken =
            mutation === 'drop'
              ? { sizeLayerIds: strip(c.sizeLayerIds), sharedLayerIds: strip(c.sharedLayerIds), ignoredLayerIds: strip(c.ignoredLayerIds) }
              : mutation === 'duplicate'
                ? { ...c, ignoredLayerIds: [...c.ignoredLayerIds, victim] }
                : { ...c, sharedLayerIds: [...c.sharedLayerIds, '999R0'] }
          const r = validateSelection(facts, { ...sel, classification: broken })
          expect(r.ok).toBe(false)
          if (r.ok) return
          const expected = { drop: 'UNCLASSIFIED_LAYER', duplicate: 'DUPLICATE_LAYER', unknown: 'UNKNOWN_LAYER' }[mutation]
          expect(r.errors.map((e) => e.code)).toContain(expected)
        },
      ),
    )
  })

  it('verifyFacts(f, f) is always ok', () => {
    fc.assert(
      fc.property(scenario, fc.integer({ min: 0, max: 5 }), ({ facts }, minor) => {
        const f: PdfFacts = { ...facts, rulesVersion: `1.${minor}.0` }
        expect(verifyFacts(f, structuredClone(f))).toEqual({ ok: true })
      }),
    )
  })
})
