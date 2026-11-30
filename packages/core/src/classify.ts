import type { LayerClassification, LayerTreeNode, PdfFacts } from './types.js'

/** Group labels that mark every layer inside as a size. */
export const SIZE_GROUP_WORDS = ['size', 'sizes', 'storlek', 'storlekar', 'str'] as const

/** Home-print aids. */
export const IGNORED_KEYWORDS = ['tile', 'tiling', 'grid', 'a4', 'letter', 'print at home', 'utskrift hemma'] as const

export const SHARED_KEYWORDS = [
  'text',
  'info',
  'legend',
  'title',
  'logo',
  'label',
  'notch',
  'grain',
  'grainline',
  'trådriktning',
  'markering',
  'all sizes',
  'alla storlekar',
  'test square',
  'kontrollruta',
] as const

/** NFC → lowercase → collapse whitespace → trim. */
export function normaliseName(name: string): string {
  return name.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim()
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whole-word / whole-phrase matcher: not preceded or followed by a letter or digit. */
function wordMatcher(words: readonly string[]): RegExp {
  const alt = words
    .map((w) => normaliseName(w))
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|')
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}\\p{N}])`, 'u')
}

const SIZE_GROUP_RE = wordMatcher(SIZE_GROUP_WORDS)
const IGNORED_RE = wordMatcher(IGNORED_KEYWORDS)
const SHARED_RE = wordMatcher(SHARED_KEYWORDS)

// ----- size names

const LETTER = '(?:xxs|2xs|xs|s|m|l|xl|xxl|2xl|xxxl|3xl|xxxxl|4xl|xxxxxl|5xl)'
/** No leading zeros except US "0" and "00". */
const NUMBER = '(?:00|0|[1-9]\\d{0,2})'
const CUP = '(?:[a-h]{1,2})'
const FIT = '(?:tall|short|petite|regular|long|curvy|plus)'
const QUALIFIER = `(?:${CUP}(?: ?cup)?|cup ?${CUP}|${FIT})`

const PREFIX_RE = /^(?:size|storlek|taille|str)(?:\.|(?=\s|\d|$))\s*/u
const LETTER_RE = new RegExp(`^${LETTER}$`, 'u')
const NUMBER_RE = new RegExp(`^${NUMBER}$`, 'u')
const PAIR_RE = new RegExp(`^(${NUMBER}) ?/ ?(${NUMBER})$`, 'u')
/** Letter-size range, e.g. `s-m`, `l–xl`, `xxs/xs` (added in 1.1.0). */
const LETTER_RANGE_RE = new RegExp(`^${LETTER} ?[-\u2013/] ?${LETTER}$`, 'u')
const LETTER_QUAL_RE = new RegExp(`^${LETTER} ${QUALIFIER}$`, 'u')
const NUMBER_QUAL_RE = new RegExp(`^(${NUMBER}) ?${QUALIFIER}$`, 'u')

const isUs = (n: number) => n >= 0 && n <= 24
const isAdult = (n: number) => n >= 30 && n <= 64
const isChild = (n: number) => n >= 44 && n <= 176
const isSizeNumber = (n: number) => isUs(n) || isAdult(n) || isChild(n)

/** True when a normalised layer name is a pattern size (rule 4). */
export function isSizeName(normalised: string): boolean {
  const r = normalised.replace(PREFIX_RE, '').trim()
  if (r === '') return false
  if (LETTER_RE.test(r)) return true
  if (NUMBER_RE.test(r)) return isSizeNumber(Number(r))
  const pair = PAIR_RE.exec(r)
  if (pair) return isChild(Number(pair[1])) && isChild(Number(pair[2]))
  if (LETTER_RANGE_RE.test(r)) return true
  if (LETTER_QUAL_RE.test(r)) return true
  const nq = NUMBER_QUAL_RE.exec(r)
  if (nq) return isSizeNumber(Number(nq[1]))
  return false
}

export type LayerKind = 'size' | 'shared' | 'ignored'

/** Classify one layer; `groupLabels` are the labels of all ancestor groups. */
export function classifyLayer(name: string, groupLabels: readonly (string | null)[]): LayerKind {
  if (groupLabels.some((l) => l !== null && SIZE_GROUP_RE.test(normaliseName(l)))) return 'size'
  const n = normaliseName(name)
  if (IGNORED_RE.test(n)) return 'ignored'
  if (SHARED_RE.test(n)) return 'shared'
  if (isSizeName(n)) return 'size'
  return 'shared'
}

/** layerId → labels of the groups that contain it (first occurrence in the tree wins). */
function ancestorLabels(tree: LayerTreeNode[]): Map<string, (string | null)[]> {
  const out = new Map<string, (string | null)[]>()
  const walk = (nodes: LayerTreeNode[], labels: (string | null)[]) => {
    for (const n of nodes) {
      if (n.kind === 'layer') {
        if (!out.has(n.layerId)) out.set(n.layerId, labels)
      } else walk(n.children, [...labels, n.label])
    }
  }
  walk(tree, [])
  return out
}

export function suggestClassification(facts: PdfFacts): LayerClassification {
  const labels = ancestorLabels(facts.layerTree)
  const result: LayerClassification = { sizeLayerIds: [], sharedLayerIds: [], ignoredLayerIds: [] }
  for (const layer of facts.layers) {
    // Rule 0 (1.1.0): a layer drawn on no page prints nothing, whatever its name.
    const kind = layer.pages?.length === 0 ? 'ignored' : classifyLayer(layer.name, labels.get(layer.layerId) ?? [])
    if (kind === 'size') result.sizeLayerIds.push(layer.layerId)
    else if (kind === 'ignored') result.ignoredLayerIds.push(layer.layerId)
    else result.sharedLayerIds.push(layer.layerId)
  }
  return result
}
