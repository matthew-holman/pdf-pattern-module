# Testing

A release ships only if every runtime produces byte-identical canonical JSON for every
fixture.

## Fixture corpus — `packages/fixtures/corpus/<name>/`

Each folder: `file.pdf` + `expected.json`:

```jsonc
{
  "analysis": { "ok": true, "facts": { ... } },   // or { "ok": false, "error": { "code": "NOT_PDF" } }
  "classification": { "sizeLayerIds": [], "sharedLayerIds": [], "ignoredLayerIds": [] },
  "cases": [
    { "selection": { ... }, "settings": { ... }, "price": { ... }, "plan": { ... } }
  ]
}
```

`classification` is the *correct* one (what a person would confirm); the suite reports
how many layers the heuristic got right and fails on any size↔shared confusion.

Generated now (D-9): nested size groups, flat size names, no layers, A4 home-print,
mixed A0+A4, larger than A0, rotated, UserUnit ≠ 1, CropBox < MediaBox, encrypted
(user password), encrypted (owner password only), truncated, renamed JPEG.
Still needed: 5–10 real designer A0 files and the largest real file (performance).

## Test suites

- **Golden** (`packages/fixtures/test/golden.test.ts`): `analysePdf` equals expected
  facts; each case prices and plans as expected; Σ job.sheets × copies = sheetsTotal.
- **Core unit** (`packages/core/test/*.test.ts`): geometry, heuristic, validation,
  pricing, verification, planning, with hand-written facts.
- **Property** (fast-check): price ≥ minimum, ≥ 0, linear in copies above the minimum;
  non-partition classifications rejected; `verifyFacts(f, f)` ok; plan/price invariant.
- **Print adapter** (`packages/print/test`): every fixture plan is written, reopened
  through the pdfjs reader and its default visibility checked against the plan.
- **Parity** (`npm run parity`): writes `tools/parity/out/node.json` (sorted keys).
  Browser Worker (Playwright) and workerd runners must produce the same file — not yet
  wired (D-12).
