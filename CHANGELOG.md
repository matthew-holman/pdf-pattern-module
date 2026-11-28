# Changelog

Each release lists the package version and the `rulesVersion` it implements.
A rules **major** means stored facts become `FACTS_OUTDATED`; see docs/rules.md.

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
