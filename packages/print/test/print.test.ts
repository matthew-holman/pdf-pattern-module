import { describe, expect, it } from 'vitest'
import type { PrintJob, PrintPlan } from '@sewprinty/pattern-core'
import { createPdfjsReader } from '@sewprinty/pattern-pdfjs'
import { listFixtures, loadFixture } from '../../fixtures/src/corpus.js'
import { checkPrintJobPdf, writePrintJobPdf } from '../src/index.js'

const reader = createPdfjsReader()
const fixtures = await listFixtures()
const planned: { name: string; i: number; bytes: Uint8Array; plan: PrintPlan; job: PrintJob }[] = []
for (const name of fixtures) {
  const { bytes, expected } = await loadFixture(name)
  expected.cases.forEach((c, i) => {
    if (c.plan.ok) for (const job of c.plan.plan.jobs) planned.push({ name, i, bytes, plan: c.plan.plan, job })
  })
}

describe('print adapter', () => {
  it.each(planned.map((p) => [`${p.name} case ${p.i + 1} job ${p.job.jobKey}`, p] as const))('%s', async (_, p) => {
    const written = await writePrintJobPdf(p.bytes, p.plan, p.job.jobKey)
    if (p.name === 'encrypted-owner-only') {
      expect(written).toEqual({ ok: false, code: 'UNSUPPORTED_ENCRYPTION' })
      return
    }
    expect(written.ok).toBe(true)
    if (!written.ok) return
    expect(await checkPrintJobPdf(written.bytes, p.job, reader)).toEqual({ ok: true })
  })

  it('detects a job PDF whose visibility does not match the plan', async () => {
    const p = planned.find((x) => x.job.layersOn.length > 0 && x.job.layersOff.length > 0)!
    const written = await writePrintJobPdf(p.bytes, p.plan, p.job.jobKey)
    if (!written.ok) throw new Error('write failed')
    const swapped = { ...p.job, layersOn: p.job.layersOff, layersOff: p.job.layersOn }
    const r = await checkPrintJobPdf(written.bytes, swapped, reader)
    expect(r.ok).toBe(false)
  })
})
