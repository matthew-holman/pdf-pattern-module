/**
 * Runtime-neutral parity logic: bundled into the browser worker and the workerd script,
 * and run directly in Node. No Node, DOM or Workers APIs beyond `atob`.
 */
import { canonicalJson, RULES_VERSION } from '@sewprinty/pattern-core'
import { createPdfjsReader } from '@sewprinty/pattern-pdfjs'
import { runFixture, type Expected } from '@sewprinty/pattern-fixtures'

export interface ParityInput {
  name: string
  /** The fixture PDF, base64. */
  pdf: string
  cases: Expected['cases']
}

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Canonical JSON of every fixture's outputs: the bytes compared across runtimes. */
export async function runAll(inputs: ParityInput[]): Promise<string> {
  const reader = createPdfjsReader()
  const fixtures: Record<string, unknown> = {}
  for (const input of inputs) {
    fixtures[input.name] = await runFixture(fromBase64(input.pdf), { cases: input.cases }, reader)
  }
  return canonicalJson({ rulesVersion: RULES_VERSION, fixtures })
}
