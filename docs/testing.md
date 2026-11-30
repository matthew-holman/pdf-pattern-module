# Testing

A release ships only if every runtime produces byte-identical canonical JSON for every
fixture.

## Fixture corpus — `packages/fixtures/corpus/<name>/`

Each folder: one PDF (`file.pdf`, or any single `*.pdf`) + `expected.json`:

```jsonc
{
  "review": { "classification": "confirmed" | "heuristic", "reviewed": true | false },
  "analysis": { "ok": true, "facts": { ... } },   // or { "ok": false, "error": { "code": "NOT_PDF" } }
  "classification": { "sizeLayerIds": [], "sharedLayerIds": [], "ignoredLayerIds": [] },
  "cases": [
    { "selection": { ... }, "count": { "ok": true, "count": { ... } }, "plan": { "ok": true, "plan": { ... } } }
  ]
}
```

`classification` is the *correct* one (what a person would confirm); the suite reports
how many layers the heuristic got right and fails on any size↔shared confusion.

Generated now (D-9): layer page usage (marked content, form, XObject `/OC`, OCMD, unused), nested size groups, flat size names, no layers, A4 home-print,
mixed A0+A4, larger than A0, rotated, UserUnit ≠ 1, CropBox < MediaBox, encrypted
(user password), encrypted (owner password only), truncated, renamed JPEG.
Real files so far: Chanterelle, Petrichor, Slow Shirt (A0, US sizes 0–24) and That Shirt
(A4 home-print, letter-size ranges, two stale layer copies). Still needed: more designers
and the largest real file (performance).

### Adding a real pattern file

1. Check the designer's permission, and that the repository is private.
2. `packages/fixtures/corpus/<designer-pattern>/<any name>.pdf` — one PDF per folder
   (`file.pdf` for generated ones; real files may keep their own names).
3. `npm run fixtures:record` writes `expected.json` for every folder that lacks one:
   - classification = the heuristic's suggestion (`review.classification: "heuristic"`);
   - selections = first size together ×1, all sizes together ×1, first + last size
     per_size ×2 (no-layer files: together ×1 and ×3), each counted and planned;
   - `review.reviewed: false`.
4. Review it: page sizes against the PDF's document properties, layer names and ids
   against the viewer's layer panel, and above all the classification. The golden test
   lists unreviewed fixtures on every run.
5. If the heuristic got layers wrong, write a `fixture.json` beside the PDF with the
   correct classification (layer **names**, same shape as `FIXTURE_SPECS` in
   `src/cases.ts`) and optionally your own `cases`, then
   `npm run fixtures:record -- <name> --force`. Its classification is then `confirmed`
   and counts towards the heuristic accuracy score (the size↔shared check fails the build).
6. Set `review.reviewed` to `true` and commit the PDF (Git LFS), `fixture.json` and
   `expected.json` together.

An unreviewed `expected.json` records what the code does today, not what is right: it
guards against regressions and cross-runtime drift, but cannot catch a rule implemented
wrongly. `--force` overwrites, so always read the diff.

## Test suites

- **Golden** (`packages/fixtures/test/golden.test.ts`): `analysePdf` equals expected
  facts; each case counts and plans as expected; the count and the plan agree on validity
  and on `sheetsTotal` (= Σ job.sheets × copies).
- **Core unit** (`packages/core/test/*.test.ts`): geometry, heuristic, validation,
  sheet counts, verification, planning, with hand-written facts.
- **Property** (fast-check): sheets = pages × (1 or sizes) × copies and linear in copies;
  every job covers every layer once and never prints an ignored one; non-partition
  classifications rejected; `verifyFacts(f, f)` ok.
- **Print adapter** (`packages/print/test`): every fixture plan is written, reopened
  through the pdfjs reader and its default visibility checked against the plan.
- **SHA-256** (`packages/pdfjs/test`): FIPS vectors, padding boundaries and random
  chunkings against node:crypto.
- **Parity** (`npm run parity`, also in CI): every fixture in Node, a browser module Web
  Worker (Playwright) and workerd (Miniflare); outputs serialised with sorted keys into
  `tools/parity/out/<runtime>.json` and compared byte for byte. `npm run parity -- node
  browser` runs a subset.
