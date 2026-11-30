import { listFixtures, loadFixture } from '../../packages/fixtures/src/corpus.js'
import type { ParityInput } from './shared.js'

/** Node-side: every corpus fixture as a runtime-neutral input. */
export async function loadInputs(): Promise<ParityInput[]> {
  const inputs: ParityInput[] = []
  for (const name of await listFixtures()) {
    const { bytes, expected } = await loadFixture(name)
    inputs.push({ name, pdf: Buffer.from(bytes).toString('base64'), cases: expected.cases })
  }
  return inputs
}
