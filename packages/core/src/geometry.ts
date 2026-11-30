import type { PdfBox, RawPageGeometry } from './ports.js'
import type { PageFacts, SizeClass } from './types.js'

/** A0 is 841 × 1,189 mm; a page is A0 within ±2 mm per dimension (docs/decisions.md D-4, D-18). */
export const A0_TENTH_MM = { w: 8410, h: 11890 } as const
export const A0_TOLERANCE_TENTH_MM = 20

/** Home-print sheet sizes, tenths of a mm, ±3 mm. */
export const HOME_PRINT_SIZES_TENTH_MM = [
  { name: 'A4', w: 2100, h: 2970 },
  { name: 'Letter', w: 2159, h: 2794 },
] as const
export const HOME_PRINT_TOLERANCE_TENTH_MM = 30

/** Round half away from zero to an integer. */
export function roundHalfAwayFromZero(x: number): number {
  const r = Math.round(Math.abs(x))
  return x < 0 ? -r : r
}

/** Points × UserUnit → tenths of a mm, rounded once. */
export function pointsToTenthMm(points: number, userUnit: number): number {
  return roundHalfAwayFromZero((points * userUnit * 254) / 72)
}

/** Clip a CropBox to a MediaBox; helper for readers that see raw boxes. */
export function clipBox(media: PdfBox, crop: PdfBox | null | undefined): PdfBox {
  const m = normaliseBox(media)
  if (!crop) return m
  const c = normaliseBox(crop)
  const x1 = Math.max(m[0], c[0])
  const y1 = Math.max(m[1], c[1])
  const x2 = Math.min(m[2], c[2])
  const y2 = Math.min(m[3], c[3])
  // An empty intersection is a malformed CropBox: fall back to the MediaBox.
  if (x2 <= x1 || y2 <= y1) return m
  return [x1, y1, x2, y2]
}

function normaliseBox(b: PdfBox): PdfBox {
  return [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])]
}

export function normaliseRotation(rotate: number): 0 | 90 | 180 | 270 {
  if (!Number.isFinite(rotate)) return 0
  const r = ((Math.trunc(rotate) % 360) + 360) % 360
  return r === 90 || r === 180 || r === 270 ? r : 0
}

export function pageSizeTenthMm(g: RawPageGeometry): { widthTenthMm: number; heightTenthMm: number } {
  const userUnit = Number.isFinite(g.userUnit) && g.userUnit > 0 ? g.userUnit : 1
  const w = pointsToTenthMm(Math.abs(g.box[2] - g.box[0]), userUnit)
  const h = pointsToTenthMm(Math.abs(g.box[3] - g.box[1]), userUnit)
  const rot = normaliseRotation(g.rotate)
  return rot === 90 || rot === 270 ? { widthTenthMm: h, heightTenthMm: w } : { widthTenthMm: w, heightTenthMm: h }
}

function fits(w: number, h: number, maxW: number, maxH: number): boolean {
  return (w <= maxW && h <= maxH) || (w <= maxH && h <= maxW)
}

function near(w: number, h: number, refW: number, refH: number, tol: number): boolean {
  const d = (a: number, b: number) => Math.abs(a - b) <= tol
  return (d(w, refW) && d(h, refH)) || (d(w, refH) && d(h, refW))
}

export function sizeClassOf(widthTenthMm: number, heightTenthMm: number): SizeClass {
  const maxW = A0_TENTH_MM.w + A0_TOLERANCE_TENTH_MM
  const maxH = A0_TENTH_MM.h + A0_TOLERANCE_TENTH_MM
  if (!fits(widthTenthMm, heightTenthMm, maxW, maxH)) return 'OVERSIZE'
  if (near(widthTenthMm, heightTenthMm, A0_TENTH_MM.w, A0_TENTH_MM.h, A0_TOLERANCE_TENTH_MM)) return 'A0'
  for (const s of HOME_PRINT_SIZES_TENTH_MM) {
    if (near(widthTenthMm, heightTenthMm, s.w, s.h, HOME_PRINT_TOLERANCE_TENTH_MM)) return 'HOME_PRINT'
  }
  return 'OTHER'
}

export function pageFacts(g: RawPageGeometry): PageFacts {
  const { widthTenthMm, heightTenthMm } = pageSizeTenthMm(g)
  return { widthTenthMm, heightTenthMm, sizeClass: sizeClassOf(widthTenthMm, heightTenthMm) }
}
