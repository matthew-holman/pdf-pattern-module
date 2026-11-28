import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { planPrint, priceLine, validateSelection, verifyFacts, type PdfFacts, type PricingSettings, type PrintSelection } from '../src/index.js'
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

const settingsArb = fc.record({
  settingsVersion: fc.nat({ max: 1000 }),
  pricePerSheetOre: fc.integer({ min: 0, max: 100_000 }),
  minimumChargeOre: fc.integer({ min: 0, max: 1_000_000 }),
  maxCopies: fc.constant(50),
  vatRateBasisPoints: fc.integer({ min: 0, max: 10_000 }),
}) satisfies fc.Arbitrary<PricingSettings>

describe('properties', () => {
  it('price is never negative, never below the minimum, VAT within the total', () => {
    fc.assert(
      fc.property(scenario, settingsArb, ({ facts, sel }, settings) => {
        const r = priceLine(facts, sel, settings)
        expect(r.ok).toBe(true)
        if (!r.ok) return
        const p = r.price
        expect(p.totalOre).toBeGreaterThanOrEqual(0)
        expect(p.totalOre).toBeGreaterThanOrEqual(settings.minimumChargeOre)
        expect(p.vatOre).toBeGreaterThanOrEqual(0)
        expect(p.vatOre).toBeLessThanOrEqual(p.totalOre)
        for (const v of Object.values(p)) if (typeof v === 'number') expect(Number.isSafeInteger(v)).toBe(true)
      }),
    )
  })

  it('price is linear in copies above the minimum', () => {
    fc.assert(
      fc.property(scenario, settingsArb, fc.integer({ min: 1, max: 25 }), ({ facts, sel }, settings, k) => {
        const s = { ...settings, minimumChargeOre: 0 }
        const one = priceLine(facts, { ...sel, copies: 1 }, s)
        const many = priceLine(facts, { ...sel, copies: k }, s)
        if (!one.ok || !many.ok) throw new Error('expected valid')
        expect(many.price.totalOre).toBe(one.price.totalOre * k)
      }),
    )
  })

  it('what is printed equals what is charged', () => {
    fc.assert(
      fc.property(scenario, settingsArb, ({ facts, sel }, settings) => {
        const r = priceLine(facts, sel, settings)
        if (!r.ok) throw new Error('expected valid')
        const plan = planPrint(facts, sel)
        const printed = plan.jobs.reduce((n, j) => n + j.sheets, 0) * plan.copies
        expect(printed).toBe(r.price.sheetsTotal)
        for (const j of plan.jobs) {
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
