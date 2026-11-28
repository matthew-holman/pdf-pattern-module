import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Expected } from './golden.js'

/** Node-only corpus access (tests, recorder, Node parity runner). */
export const CORPUS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'corpus')

export async function listFixtures(): Promise<string[]> {
  const entries = await readdir(CORPUS_DIR, { withFileTypes: true })
  return entries.filter((e) => e.isDirectory()).map((e) => e.name).sort()
}

export async function loadFixture(name: string): Promise<{ bytes: Uint8Array; expected: Expected }> {
  const dir = join(CORPUS_DIR, name)
  const bytes = new Uint8Array(await readFile(join(dir, 'file.pdf')))
  const expected = JSON.parse(await readFile(join(dir, 'expected.json'), 'utf8')) as Expected
  return { bytes, expected }
}
