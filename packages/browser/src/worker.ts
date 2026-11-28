/// <reference lib="webworker" />
/**
 * Web Worker entry. Bundle this file as a module worker; it exposes PatternWorkerApi.
 * All PDF work happens here so the main thread never blocks.
 */
import * as Comlink from 'comlink'
import * as pdfjs from 'pdfjs-dist'
// Registers globalThis.pdfjsWorker, so pdf.js parses in this thread instead of spawning a nested worker.
import 'pdfjs-dist/build/pdf.worker.mjs'
import { analysePdf, planPrint, priceLine, suggestClassification } from '@sewprinty/pattern-core'
import { byteSourceFromBlob, createPdfjsReader } from '@sewprinty/pattern-pdfjs'
import type { PatternWorkerApi } from './api.js'

const reader = createPdfjsReader({ pdfjs })

let current: AbortController | null = null

const api: PatternWorkerApi = {
  async analyse(file, maxBytes, onProgress) {
    current?.abort()
    const controller = new AbortController()
    current = controller
    const options = onProgress
      ? { maxBytes, signal: controller.signal, onProgress: (p: Parameters<typeof onProgress>[0]) => void onProgress(p) }
      : { maxBytes, signal: controller.signal }
    try {
      return await analysePdf(byteSourceFromBlob(file), reader, options)
    } finally {
      if (current === controller) current = null
    }
  },
  suggestClassification: (facts) => suggestClassification(facts),
  priceLine: (facts, selection, settings) => priceLine(facts, selection, settings),
  planPrint: (facts, selection) => planPrint(facts, selection),

  async renderFirstPage(file, maxCssPixels) {
    try {
      const data = new Uint8Array(await file.slice(0, file.size).arrayBuffer())
      const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise
      try {
        const page = await doc.getPage(1)
        const base = page.getViewport({ scale: 1 })
        const scale = maxCssPixels / Math.max(base.width, base.height)
        const viewport = page.getViewport({ scale })
        const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport }).promise
        return await canvas.convertToBlob({ type: 'image/png' })
      } finally {
        await doc.destroy()
      }
    } catch {
      return null
    }
  },
}

Comlink.expose(api)
