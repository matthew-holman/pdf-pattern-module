import { access, readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Expected } from './golden.js'

/** Node-only corpus access (tests, recorder, Node parity runner). */
export const CORPUS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'corpus')

export async function listFixtures(): Promise<string[]> {
  const entries = await readdir(CORPUS_DIR, { withFileTypes: true })
  return entries.filter((e) => e.isDirectory()).map((e) => e.name).sort()
}

/**
 * The fixture's PDF: `file.pdf`, or else the folder's only `*.pdf` (real files keep
 * their own names). Zero or several PDFs is an error.
 */
export async function fixturePdfPath(name: string): Promise<string> {
  const dir = join(CORPUS_DIR, name)
  const named = join(dir, 'file.pdf')
  if (await access(named).then(() => true, () => false)) return named
  const pdfs = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith('.pdf'))
  if (pdfs.length !== 1) {
    throw new Error(`${name}: expected exactly one .pdf in ${dir}, found ${pdfs.length ? pdfs.join(', ') : 'none'}`)
  }
  return join(dir, pdfs[0]!)
}

export async function loadFixture(name: string): Promise<{ bytes: Uint8Array; expected: Expected }> {
  const dir = join(CORPUS_DIR, name)
  const bytes = new Uint8Array(await readFile(await fixturePdfPath(name)))
  const expectedPath = join(dir, 'expected.json')
  if (!(await access(expectedPath).then(() => true, () => false))) {
    throw new Error(`${name}: no expected.json — run \`npm run fixtures:record\``)
  }
  const expected = JSON.parse(await readFile(expectedPath, 'utf8')) as Expected
  return { bytes, expected }
}
