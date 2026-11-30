/**
 * Generates the synthetic fixture PDFs deterministically (fixed metadata, no dates),
 * so regenerating gives identical bytes. Real designer files are added by hand next to
 * these and are never touched by this script.
 *
 *   npm run fixtures            # write PDFs for every generated fixture
 *   npm run fixtures -- --record  # also rewrite their expected.json from current output; review the diff!
 *
 * Real PDFs: see scripts/record.ts (npm run fixtures:record).
 */
import { createHash, createCipheriv } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFPage, PDFRef, degrees, type PDFDict } from 'pdf-lib'

const CORPUS = join(dirname(fileURLToPath(import.meta.url)), '..', 'corpus')

const PT_PER_MM = 72 / 25.4
const mm = (v: number) => v * PT_PER_MM
const A0: [number, number] = [mm(841), mm(1189)]
const A4: [number, number] = [mm(210), mm(297)]
const LETTER: [number, number] = [612, 792]

// ------------------------------------------------------------------ pdf-lib helpers

async function newDoc(): Promise<PDFDocument> {
  return PDFDocument.create({ updateMetadata: false })
}

async function save(doc: PDFDocument): Promise<Uint8Array> {
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false })
}

type OrderItem = string | { label: string | null; items: OrderItem[] }

interface LayerSpec {
  key: string
  name: string
  off?: boolean
}

/** Adds OCGs, /OCProperties, and draws one marked-content rectangle per layer on every page. */
function addLayers(doc: PDFDocument, layers: LayerSpec[], order: OrderItem[] | null, draw = true): Map<string, PDFRef> {
  const ctx = doc.context
  const refs = new Map<string, PDFRef>()
  for (const l of layers) {
    const ocg = ctx.obj({ Type: 'OCG', Name: PDFHexString.fromText(l.name) })
    refs.set(l.key, ctx.register(ocg))
  }
  const toArray = (items: OrderItem[]): PDFArray => {
    const arr = ctx.obj([]) as PDFArray
    for (const it of items) {
      if (typeof it === 'string') arr.push(refs.get(it)!)
      else {
        const sub = toArray(it.items)
        if (it.label !== null) sub.insert(0, PDFHexString.fromText(it.label))
        arr.push(sub)
      }
    }
    return arr
  }
  const d: Record<string, unknown> = {
    ON: layers.filter((l) => !l.off).map((l) => refs.get(l.key)!),
    OFF: layers.filter((l) => l.off).map((l) => refs.get(l.key)!),
  }
  const dDict = ctx.obj(d as never) as unknown as PDFDict
  if (order) dDict.set(PDFName.of('Order'), toArray(order))
  const props = ctx.obj({ OCGs: layers.map((l) => refs.get(l.key)!) } as never) as unknown as PDFDict
  props.set(PDFName.of('D'), dDict)
  doc.catalog.set(PDFName.of('OCProperties'), props)

  if (draw) for (const page of doc.getPages()) drawLayers(doc, page, layers, refs)
  return refs
}

function drawLayers(doc: PDFDocument, page: PDFPage, layers: LayerSpec[], refs: Map<string, PDFRef>): void {
  const ctx = doc.context
  const props = ctx.obj({}) as PDFDict
  let ops = ''
  layers.forEach((l, i) => {
    const tag = `oc${i}`
    props.set(PDFName.of(tag), refs.get(l.key)!)
    const y = 20 + i * 12
    ops += `/OC /${tag} BDC 0 0 0 RG 20 ${y} m ${page.getWidth() - 20} ${y} l S EMC\n`
  })
  const resources = page.node.Resources() ?? (ctx.obj({}) as PDFDict)
  resources.set(PDFName.of('Properties'), props)
  page.node.set(PDFName.of('Resources'), resources)
  page.node.addContentStream(ctx.register(ctx.stream(ops)))
}

// ------------------------------------------------------------------ fixtures

type Builder = () => Promise<Uint8Array>

const SIZE_GROUP_LAYERS: LayerSpec[] = [
  { key: 'text', name: 'Text & info' },
  { key: 'grain', name: 'Grainline' },
  { key: 'grid', name: 'Tiling grid', off: true },
  { key: 'w34', name: 'W34' },
  { key: 'w36', name: 'W36' },
  { key: 'w38', name: 'W38' },
  { key: 'p50', name: 'Plus 50' },
  { key: 'p52', name: 'Plus 52' },
]

const builders: Record<string, Builder> = {
  async 'nested-size-groups'() {
    const doc = await newDoc()
    doc.addPage(A0)
    doc.addPage(A0)
    addLayers(doc, SIZE_GROUP_LAYERS, [
      'text',
      'grain',
      'grid',
      { label: 'Sizes', items: [{ label: 'Woman', items: ['w34', 'w36', 'w38'] }, { label: 'Plus', items: ['p50', 'p52'] }] },
    ])
    return save(doc)
  },

  async 'flat-size-names'() {
    const doc = await newDoc()
    doc.addPage([mm(800), mm(1100)])
    addLayers(
      doc,
      [
        { key: 'xs', name: 'Size XS' },
        { key: 's', name: 'S' },
        { key: 'm', name: 'M' },
        { key: 'xxl', name: '2XL' },
        { key: 'cup', name: '38 C cup' },
        { key: 'tall', name: 'M tall' },
        { key: 'child', name: 'str. 98/104' },
        { key: 'notch', name: 'Notches' },
        { key: 'grain', name: 'Trådriktning' },
        { key: 'ctx', name: 'Context notes' },
        { key: 'home', name: 'Print at home tiles', off: true },
        { key: 's40', name: 'Storlek 40' },
        { key: 'nfd', name: 'Me\u0301lange  notes' }, // decomposed é: NFC composes it; the double space is kept
      ],
      null,
    )
    return save(doc)
  },

  /**
   * Every way a page can use a layer (rules 1.1.0 page usage):
   *   S      marked content on pages 1–2        M     marked content on page 3
   *   Notes  marked content inside a form XObject drawn on every page
   *   Grain  a form XObject whose own /OC is Grain, drawn on page 2
   *   Legend only through an OCMD, on page 1     Old S  never drawn (Illustrator leftover)
   */
  async 'layer-page-usage'() {
    const doc = await newDoc()
    for (let i = 0; i < 3; i++) doc.addPage(A0)
    const keys = ['s', 'm', 'notes', 'grain', 'legend', 'olds']
    const names = ['S', 'M', 'Notes', 'Grain', 'Legend', 'Old S']
    const refs = addLayers(doc, keys.map((key, i) => ({ key, name: names[i]! })), keys, false)
    const ctx = doc.context
    const ref = (k: string) => refs.get(k)!
    const line = (y: number) => `0 0 0 RG 20 ${y} m 400 ${y} l S\n`

    const notesForm = ctx.register(
      ctx.stream(`/OC /n BDC ${line(50)}EMC\n`, {
        Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 500, 500],
        Resources: { Properties: { n: ref('notes') } },
      } as never),
    )
    const grainForm = ctx.register(
      ctx.stream(line(80), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 500, 500], OC: ref('grain') } as never),
    )
    const legendOcmd = ctx.register(ctx.obj({ Type: 'OCMD', OCGs: [ref('legend')] } as never))

    doc.getPages().forEach((page, i) => {
      const n = i + 1
      let ops = '/Fn Do\n'
      if (n <= 2) ops += `/OC /s BDC ${line(110)}EMC\n`
      if (n === 3) ops += `/OC /m BDC ${line(140)}EMC\n`
      if (n === 2) ops += '/Fg Do\n'
      if (n === 1) ops += `/OC /lg BDC ${line(170)}EMC\n`
      const resources = ctx.obj({
        Properties: { s: ref('s'), m: ref('m'), lg: legendOcmd, olds: ref('olds') },
        XObject: { Fn: notesForm, Fg: grainForm },
      } as never) as unknown as PDFDict
      page.node.set(PDFName.of('Resources'), resources)
      page.node.addContentStream(ctx.register(ctx.stream(ops)))
    })
    return save(doc)
  },

  async 'no-layers'() {
    const doc = await newDoc()
    doc.addPage(A0)
    return save(doc)
  },

  async 'a4-home-print'() {
    const doc = await newDoc()
    for (let i = 0; i < 3; i++) doc.addPage(A4)
    addLayers(doc, [{ key: 's', name: 'S' }, { key: 'm', name: 'M' }, { key: 'grid', name: 'A4 grid' }], null)
    return save(doc)
  },

  async 'mixed-a0-a4'() {
    const doc = await newDoc()
    doc.addPage(A0)
    doc.addPage(A4)
    doc.addPage(LETTER)
    addLayers(doc, [{ key: 'a', name: '36' }, { key: 'b', name: '38' }, { key: 'c', name: '40' }, { key: 't', name: 'Title' }], [
      't',
      'a',
      'b',
      'c',
    ])
    return save(doc)
  },

  async 'larger-than-a0'() {
    const doc = await newDoc()
    doc.addPage(A0)
    doc.addPage([mm(900), mm(1300)])
    doc.addPage([mm(843), mm(1191)]) // exactly at the tolerance: fits
    doc.addPage([mm(843.1), mm(1189)]) // just over: oversize
    return save(doc)
  },

  async rotated() {
    const doc = await newDoc()
    doc.addPage([A0[1], A0[0]]).setRotation(degrees(90))
    doc.addPage(A4).setRotation(degrees(270))
    doc.addPage(A0).setRotation(degrees(180))
    return save(doc)
  },

  async 'user-unit'() {
    const doc = await newDoc()
    const p = doc.addPage([A0[0] / 2, A0[1] / 2])
    p.node.set(PDFName.of('UserUnit'), doc.context.obj(2))
    return save(doc)
  },

  async 'cropbox-smaller'() {
    const doc = await newDoc()
    const p1 = doc.addPage([mm(1000), mm(1300)])
    p1.setCropBox(mm(50), mm(50), A0[0], A0[1])
    const p2 = doc.addPage(A0)
    p2.setCropBox(mm(-100), mm(100), mm(500), mm(2000)) // clipped to MediaBox: 400 × 1089 mm
    return save(doc)
  },

  async 'encrypted-user-password'() {
    return encryptedPdf({ userPassword: 'secret', ownerPassword: 'owner' })
  },

  async 'encrypted-owner-only'() {
    return encryptedPdf({ userPassword: '', ownerPassword: 'owner' })
  },

  async truncated() {
    const full = await builders['nested-size-groups']!()
    return full.subarray(0, Math.floor(full.length * 0.4))
  },

  async 'renamed-jpeg'() {
    // A minimal JFIF header + filler, saved as .pdf.
    const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00]
    const body = new Uint8Array(2048)
    body.set(head)
    body[2046] = 0xff
    body[2047] = 0xd9
    return body
  },
}

// ------------------------------------------------------------------ RC4 40-bit (Standard security handler, R2)

const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex')

function rc4(key: Buffer, data: Buffer): Buffer {
  try {
    const c = createCipheriv('rc4', key, null)
    return Buffer.concat([c.update(data), c.final()])
  } catch {
    // OpenSSL 3 may not ship RC4 in the default provider: plain JS fallback.
    const s = Array.from({ length: 256 }, (_, i) => i)
    let j = 0
    for (let i = 0; i < 256; i++) {
      j = (j + s[i]! + key[i % key.length]!) & 255
      ;[s[i], s[j]] = [s[j]!, s[i]!]
    }
    const out = Buffer.alloc(data.length)
    let i = 0
    j = 0
    for (let k = 0; k < data.length; k++) {
      i = (i + 1) & 255
      j = (j + s[i]!) & 255
      ;[s[i], s[j]] = [s[j]!, s[i]!]
      out[k] = data[k]! ^ s[(s[i]! + s[j]!) & 255]!
    }
    return out
  }
}

const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest()
const padPassword = (pw: string) => Buffer.concat([Buffer.from(pw, 'latin1'), PAD]).subarray(0, 32)

function encryptedPdf({ userPassword, ownerPassword }: { userPassword: string; ownerPassword: string }): Uint8Array {
  const id = md5(Buffer.from(`sewprinty-fixture-${userPassword}-${ownerPassword}`))
  const P = -44 // print allowed; modify, copy, annotate not allowed
  const pBytes = Buffer.alloc(4)
  pBytes.writeInt32LE(P)
  const O = rc4(md5(padPassword(ownerPassword)).subarray(0, 5), padPassword(userPassword))
  const key = md5(padPassword(userPassword), O, pBytes, id).subarray(0, 5)
  const U = rc4(key, PAD)
  const objKey = (num: number) => md5(key, Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0])).subarray(0, 10)

  const content = rc4(objKey(4), Buffer.from('0 0 0 RG 20 20 m 200 200 l S\n', 'latin1'))
  const [w, h] = A0.map((v) => v.toFixed(4))
  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents 4 0 R /Resources << >> >>\nendobj\n`,
    Buffer.concat([Buffer.from(`4 0 obj\n<< /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream\nendobj\n', 'latin1')]),
    `5 0 obj\n<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${P} >>\nendobj\n`,
  ].map((o) => (typeof o === 'string' ? Buffer.from(o, 'latin1') : o))

  const header = Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')
  const offsets: number[] = []
  let pos = header.length
  for (const o of objects) {
    offsets.push(pos)
    pos += o.length
  }
  const xref =
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 5 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>] >>\n` +
    `startxref\n${pos}\n%%EOF\n`
  return new Uint8Array(Buffer.concat([header, ...objects, Buffer.from(xref, 'latin1')]))
}

// ------------------------------------------------------------------ main

async function main() {
  const record = process.argv.includes('--record')
  for (const [name, build] of Object.entries(builders)) {
    const dir = join(CORPUS, name)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'file.pdf'), await build())
    console.log(`wrote ${name}/file.pdf`)
  }
  if (record) {
    const { recordExpected } = await import('../src/record.js')
    await recordExpected(Object.keys(builders), { force: true, reviewed: true })
  }
}

await main()
