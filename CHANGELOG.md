# Changelog

Each release lists the package version and the `rulesVersion` it implements.
A rules **major** means stored facts become `FACTS_OUTDATED`; see docs/rules.md.

## v1.1.0 — rulesVersion 1.1.0 (minor)

- Facts: optional `LayerFacts.pages`, the pages whose content draws each layer (read
  from pdf.js's print operator list: marked content, forms, XObject `/OC`, annotations,
  OCMDs). New warning `UNUSED_LAYERS`; new selection code `SIZE_LAYER_UNUSED`.
  Facts from 1.0.x stay valid (no `pages` → the new checks are skipped).
- Reader port: `OpenedPdf.getLayerUsage(page)`.
- A0 only (D-18): every page must be A0 within ±2 mm; any other page raises blocking
  `PAGE_NOT_A0` (A4/Letter pages also keep the `HOME_PRINT_PAGES` warning). `sizeClass` is
  now `A0 | HOME_PRINT | OTHER | OVERSIZE` (was `A0_FIT | HOME_PRINT | OVERSIZE`).
- Pricing moved out to the shop (D-17): `priceLine`, `PricingSettings`, `PriceBreakdown`,
  `PriceResult`, `vatFromInclusive` and `validateSelection`'s `limits` are removed. New
  `countSheets(facts, selection)` returns a `SheetCountResult` (the sheets the shop prices);
  `planPrint` now returns a `PlanResult` instead of throwing, and `PrintPlan` carries
  `sheetsPerCopy` and `sheetsTotal`. Fixture cases record `count` and `plan` results.
- `@sewprinty/pattern-browser` removed: worker wiring, progress, cancellation and the
  preview are storefront code. `pattern-pdfjs` now exports `fileByteSource` (renamed from
  `byteSourceFromBlob`; also `memoryByteSource`, `fileHandleByteSource`, `r2ByteSource`) and
  a `createPdfjsReader()` with no options (legacy pdf.js build, in-thread, everywhere).
- SHA-256 is plain TypeScript; hash-wasm is gone (Workers forbid runtime WebAssembly).
- Parity: `npm run parity` compares Node, a browser Web Worker and workerd byte for byte;
  GitHub Actions runs it with the tests on pull requests and release tags.
- Classification heuristic: a layer on no page is suggested as ignored (fixes files with
  stale Illustrator layer copies, e.g. three sets of the same five layers).- Classification heuristic: numeric sizes 0–24 (and `00`) are size layers, so US-sized
  patterns such as `Size 0` … `Size 24` are no longer suggested as shared; letter-size
  ranges (`S-M`, `L-XL`, `XXS-XS`, also with `–` or `/`) are size layers too. Facts and
  prices are unchanged; stored classifications are the customer's and are unaffected.
- Fixtures: `npm run fixtures:record` writes `expected.json` for real PDFs (marked
  unreviewed); any single `*.pdf` per corpus folder is accepted.
- First real designer fixtures: Chanterelle, Petrichor, Slow Shirt, That Shirt.

## v1.0.0 — rulesVersion 1.0.0

- `@sewprinty/pattern-core`: types, rules 1.x, `analysePdf`, `suggestClassification`,
  `validateSelection`, `priceLine`, `verifyFacts`, `planPrint`, `rulesFor`.
- `@sewprinty/pattern-pdfjs`: `PdfReader` over pdfjs-dist 4.10.38, SHA-256 via hash-wasm,
  ByteSources for bytes, Blob/File, Node FileHandle and R2.
- `@sewprinty/pattern-print`: `writePrintJobPdf`, `checkPrintJobPdf` (pdf-lib).
- `@sewprinty/pattern-browser`: Comlink Web Worker entry with cancellation and first-page preview.
- `@sewprinty/pattern-fixtures`: 13 generated fixtures, golden runner, accuracy score.
- Spec additions in 1.0.0 (docs/decisions.md): `ABORTED`, `MALFORMED_SELECTION`,
  optional `limits` on `validateSelection`, `rulesVersion`/`layerTree`/`warnings` mismatch fields.
