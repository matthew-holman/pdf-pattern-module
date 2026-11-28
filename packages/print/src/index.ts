import { PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib'
import type { PdfReader, PrintJob, PrintPlan } from '@sewprinty/pattern-core'
import { byteSourceFromBytes } from '@sewprinty/pattern-pdfjs'

export type WriteResult =
  | { ok: true; bytes: Uint8Array }
  /** pdf-lib cannot rewrite encrypted files (spec open question: qpdf fallback). */
  | { ok: false; code: 'UNSUPPORTED_ENCRYPTION' }

export type CheckResult = { ok: true } | { ok: false; problems: string[] }

const LAYER_ID_RE = /^(\d+)R(\d+)$/

function refOf(layerId: string): PDFRef {
  const m = LAYER_ID_RE.exec(layerId)
  if (!m) throw new Error(`Not a layerId: ${layerId}`)
  return PDFRef.of(Number(m[1]), Number(m[2]))
}

function findJob(plan: PrintPlan, jobKey: string): PrintJob {
  const job = plan.jobs.find((j) => j.jobKey === jobKey)
  if (!job) throw new Error(`No job ${jobKey} in plan`)
  return job
}

function ocProperties(doc: PDFDocument): PDFDict | undefined {
  return doc.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
}

/**
 * Writes the PDF for one job of a plan: default OC config = BaseState OFF, ON = layersOn,
 * OFF = layersOff; alternate configs and /AS removed; only the job's pages kept.
 * Preconditions (verified facts, plan from planPrint) are not re-checked; violations throw.
 */
export async function writePrintJobPdf(original: Uint8Array, plan: PrintPlan, jobKey: string): Promise<WriteResult> {
  const job = findJob(plan, jobKey)
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(original, { updateMetadata: false })
  } catch (e) {
    if ((e as Error).name === 'EncryptedPDFError' || /encrypted/i.test((e as Error).message)) {
      return { ok: false, code: 'UNSUPPORTED_ENCRYPTION' }
    }
    throw e
  }
  const ctx = doc.context

  const props = ocProperties(doc)
  const layerCount = job.layersOn.length + job.layersOff.length
  if (layerCount > 0) {
    if (!props) throw new Error('Plan lists layers but the file has no /OCProperties')
    const refs = (ids: string[]) =>
      ids.map((id) => {
        const ref = refOf(id)
        const ocg = ctx.lookup(ref)
        if (!(ocg instanceof PDFDict) || ocg.get(PDFName.of('Type'))?.toString() !== '/OCG') {
          throw new Error(`Layer ${id} is not an OCG in this file`)
        }
        return ref
      })
    let d = props.lookupMaybe(PDFName.of('D'), PDFDict)
    if (!d) {
      d = ctx.obj({}) as PDFDict
      props.set(PDFName.of('D'), d)
    }
    d.set(PDFName.of('BaseState'), PDFName.of('OFF'))
    d.set(PDFName.of('ON'), ctx.obj(refs(job.layersOn)))
    d.set(PDFName.of('OFF'), ctx.obj(refs(job.layersOff)))
    d.delete(PDFName.of('AS'))
    props.delete(PDFName.of('Configs'))
  }

  const keep = new Set(job.pages)
  for (let i = doc.getPageCount() - 1; i >= 0; i--) {
    if (!keep.has(i + 1)) doc.removePage(i)
  }

  const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false })
  return { ok: true, bytes }
}

/**
 * Re-opens a written job PDF and checks it against the job before it goes to the
 * printer: default visibility through the PdfReader (pdf.js), and no /AS or /Configs.
 */
export async function checkPrintJobPdf(output: Uint8Array, job: PrintJob, reader: PdfReader): Promise<CheckResult> {
  const problems: string[] = []
  const opened = await reader.open(byteSourceFromBytes(output))
  if (!opened.ok) return { ok: false, problems: [`output does not open: ${opened.reason}`] }
  try {
    if (opened.doc.pageCount !== job.pages.length) {
      problems.push(`page count ${opened.doc.pageCount}, plan has ${job.pages.length}`)
    }
    const oc = await opened.doc.getOptionalContent()
    const visible = new Map((oc?.groups ?? []).map((g) => [`${g.ref.num}R${g.ref.gen}`, g.visible]))
    for (const id of job.layersOn) if (visible.get(id) !== true) problems.push(`${id} should be ON`)
    for (const id of job.layersOff) if (visible.get(id) !== false) problems.push(`${id} should be OFF`)
    const planned = new Set([...job.layersOn, ...job.layersOff])
    for (const id of visible.keys()) if (!planned.has(id)) problems.push(`${id} is not in the plan`)
  } finally {
    await opened.doc.close()
  }

  const doc = await PDFDocument.load(output, { updateMetadata: false })
  const props = ocProperties(doc)
  if (props?.has(PDFName.of('Configs'))) problems.push('/Configs still present')
  const d = props?.lookupMaybe(PDFName.of('D'), PDFDict)
  if (d?.has(PDFName.of('AS'))) problems.push('/AS still present')
  if (d && d.lookupMaybe(PDFName.of('BaseState'), PDFName)?.toString() !== '/OFF') problems.push('/BaseState is not /OFF')

  return problems.length ? { ok: false, problems } : { ok: true }
}
