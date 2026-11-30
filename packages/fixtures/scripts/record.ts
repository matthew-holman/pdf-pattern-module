/**
 * Writes expected.json for corpus fixtures from the current implementation.
 *
 *   npm run fixtures:record                    # every folder without an expected.json
 *   npm run fixtures:record -- my-pattern      # just these folders (still skips existing)
 *   npm run fixtures:record -- my-pattern --force   # overwrite: review the git diff!
 *
 * Without a fixture.json next to the PDF, the classification is the heuristic's
 * suggestion and the selections are standard ones; the file is marked unreviewed.
 */
import { recordExpected } from '../src/record.js'

const args = process.argv.slice(2)
const force = args.includes('--force')
const names = args.filter((a) => !a.startsWith('--'))
const written = await recordExpected(names, { force })
if (written.length === 0) console.log('nothing to record (every fixture has an expected.json; use --force to overwrite)')
