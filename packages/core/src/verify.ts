import { canonicalJson } from './canonical.js'
import { parseRulesVersion } from './version.js'
import type { Mismatch, MismatchField, PdfFacts, VerificationResult } from './types.js'

const FULL_FIELDS = ['byteSize', 'pageCount', 'pages', 'layers', 'layerTree', 'warnings', 'blockingErrors'] as const

export function verifyFacts(stored: PdfFacts, actual: PdfFacts): VerificationResult {
  if (stored.sha256 !== actual.sha256) {
    return { ok: false, mismatches: [{ field: 'sha256', stored: stored.sha256, actual: actual.sha256 }] }
  }

  const s = parseRulesVersion(stored.rulesVersion)
  const a = parseRulesVersion(actual.rulesVersion)
  const mismatches: Mismatch[] = []
  const compare = (field: MismatchField, sv: unknown, av: unknown) => {
    if (canonicalJson(sv) !== canonicalJson(av)) mismatches.push({ field, stored: sv, actual: av })
  }

  if (s && a && s.major === a.major && s.minor === a.minor) {
    for (const f of FULL_FIELDS) compare(f, stored[f], actual[f])
  } else if (s && a && s.major === a.major && a.minor > s.minor) {
    compare('pageCount', stored.pageCount, actual.pageCount)
    compare('layers', layerIdSet(stored), layerIdSet(actual))
    compare('blockingErrors', stored.blockingErrors, actual.blockingErrors)
  } else {
    mismatches.push({ field: 'rulesVersion', stored: stored.rulesVersion, actual: actual.rulesVersion })
  }

  return mismatches.length ? { ok: false, mismatches } : { ok: true }
}

function layerIdSet(f: PdfFacts): string[] {
  return f.layers.map((l) => l.layerId).sort()
}
