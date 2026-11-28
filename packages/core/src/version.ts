import type { RulesVersion } from './types.js'

/** The rules this build implements. See docs/rules.md and CHANGELOG.md. */
export const RULES_VERSION: RulesVersion = '1.0.0'

export interface ParsedVersion {
  major: number
  minor: number
  patch: number
}

/** Parses `X.Y.Z`; returns null for anything else (never throws). */
export function parseRulesVersion(v: unknown): ParsedVersion | null {
  if (typeof v !== 'string') return null
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) }
}

export function majorOf(v: unknown): number | null {
  return parseRulesVersion(v)?.major ?? null
}
