# Spec assessment and decisions

## Is the spec enough to implement?

**Yes for the core, mostly yes for the adapters.** The spec fixes the hard parts
precisely: every data type, the analysis order, rounding, size tolerances, the
classification keyword lists, the validation codes, the integer pricing and VAT formula,
the verification rules, the print plan shape and the version policy. Those are
implemented as written.

What it does **not** define, and this repo therefore had to decide:

| Gap / conflict | Resolution |
|---|---|
| `PdfReader`, `AnalysisResult`, `ValidationResult`, `SelectionError`, `AnalyseProgress`, `IssueCode` are named but never defined | Defined in `core/src/types.ts` and `ports.ts` (D-1) |
| `validateSelection(facts, selection)` must check `copies ≤ settings.maxCopies` but takes no settings | Superseded: the shop checks the maximum (D-17) |
| Cancellation outcome has no code | `ABORTED` result code (D-3) |
| "2 mm tolerance on each side" is ambiguous | +2 mm per dimension (D-4) |
| No code for a structurally broken (tampered) selection | `MALFORMED_SELECTION` (D-5) |
| `verifyFacts` says "every field" but `Mismatch.field` omits some; no rule for differing majors | Extended field union (D-6) |
| No rule for a file with OCGs but no `/Order` | Flat tree (D-7) |
| Where SHA-256 comes from, given "no globals" in the core | Reader port supplies the hasher (D-8) |
| Real designer fixture PDFs (open question in the spec) | Not available; corpus is generated (D-9) |

The spec's own open questions (copies × per-size sheets, tolerances, OCMD warning,
pdf-lib vs qpdf, minimum per line vs per order) are left as the spec currently states
them; each is isolated in one constant or function so a change is a one-line rules bump.

## Decisions

**D-1 Undefined types.**
`AnalysisResult = { ok: true; facts } | { ok: false; error: { code: AnalysisErrorCode } }`
where `AnalysisErrorCode = FILE_TOO_LARGE | NOT_PDF | ENCRYPTED | DAMAGED | NO_PAGES | ABORTED`.
Steps 1–3 failures have no facts (no reliable geometry), so they are results, not
`blockingErrors`. `PAGE_LARGER_THAN_A0` *does* produce facts (the file was read) with
a non-empty `blockingErrors`, matching the spec's `PdfFacts.blockingErrors` field.
`ValidationResult = { ok: true } | { ok: false; errors: SelectionError[] }`,
`SelectionError = { code: SelectionErrorCode; layerIds?: string[] }`.

**D-2 maxCopies in validation (superseded by D-17).** 1.0.0 took an optional
`limits: { maxCopies }` argument. Since 1.1.0 the module checks only that `copies` is a
positive integer; the maximum is shop policy and the shop checks it.

**D-3 ABORTED.** A cancelled analysis returns `{ ok: false, error: { code: 'ABORTED' } }`
rather than throwing, consistent with "errors are values". The UI ignores it (a newer
drop is already being analysed).

**D-4 A0 tolerance.** "2 mm on each side" is read as 2 mm per dimension
(≤ 843 × 1,191 mm), the stricter reading. Constant `A0_TOLERANCE_TENTH_MM = 20`.

**D-5 MALFORMED_SELECTION.** The shop API validates JSON from the network on every
cart write. A tampered body (wrong types, non-array, non-string ids) must not throw
(exceptions mean bugs), so it returns `MALFORMED_SELECTION` and checks nothing else.
Adding a code is a minor change under the spec's own policy; it is part of 1.0.0.
UI copy: "Internal error; reload".

**D-6 Verification fields.** `Mismatch.field` is extended with `layerTree`, `warnings`
and `rulesVersion` so "every field must match" can be reported faithfully. A different
major (or `actual` older than `stored`) is reported as a `rulesVersion` mismatch: the
print app is expected to analyse with `rulesFor(stored.rulesVersion)`, so this only
happens through a deployment bug. Patch differences are treated like equal versions
(a patch cannot change facts).

**D-7 Missing /Order.** All layers in `/OCGs` order, flat, so the UI still has a tree.

**D-8 Hasher on the reader port.** `PdfReader.createSha256()` returns an incremental
hasher (`update(bytes)`, `digestHex()`); the core streams the ByteSource in 4 MiB
chunks and checks the abort signal between them. The pdfjs adapter uses its own
plain-TypeScript SHA-256 (D-15).

**D-9 Fixtures.** The real designer files are still an open question, so the corpus is
generated deterministically by `packages/fixtures/scripts/generate.ts` (pdf-lib, fixed
metadata), plus a small hand-rolled RC4 encryptor for the two encrypted cases because
pdf-lib cannot encrypt and qpdf is not assumed. Expected values were checked by hand
against `rules.md`. Real files drop into `packages/fixtures/corpus/<name>/` with an
`expected.json` and are picked up by the same golden runner. Git LFS is configured for
`*.pdf` under the corpus as the spec requires.

**D-10 Layer order inside jobs.** `layersOn`/`layersOff` and per-size job order follow
PDF layer order, not the order the customer clicked sizes, so the plan is independent of
UI click order.

**D-11 Reader adapter details (pdfjs-dist 4.10.38).** 5.x fails to import on Node < 20.16
(it needs `DOMMatrix` at module load); upgrade once the Node floor moves. pdf.js already intersects CropBox
with MediaBox (`page.view`), normalises `/Rotate`, and exposes `userUnit`. Its OCG ids
are `"12R"` for generation 0, normalised to `"12R0"` here. pdf.js reports owner-only
encryption through `getPermissions() !== null`. Bytes are fed through
`PDFDataRangeTransport` (`disableAutoFetch`, `disableStream`) so only needed ranges load.
Visibility is read with `getOptionalContentConfig({ intent: 'any' })`, which applies only
`/BaseState`, `/ON`, `/OFF` (the `display`/`print` intents also apply `/Usage`).
pdf.js reshapes `/Order`: it appends OCGs missing from `/Order` as a trailing unnamed
group (the adapter removes that bucket, since the spec derives the tree from `/Order`
alone), drops empty groups, and **drops nested arrays without a string label together
with their contents**. So with the pdf.js reader, unlabelled `/Order` sub-lists never
appear in `layerTree` (the layers are still in `layers`; only the group-hint heuristic is
affected, and they still classify by name). A reader that keeps them would change facts
for such files, so it must ship as a major rules bump or match this behaviour —
tracked as an open question.

**D-13 Layer page usage (rules 1.1.0).** The first real files showed Illustrator leaving
stale copies of a whole layer set: listed in `/OCGs` and `/ON`, drawn on no page, absent from
`/Order`. A customer picking such a copy of a size would get sheets without that size, at full
price. Use is taken from pdf.js's `print` operator list (`beginMarkedContentProps` with `OC`),
which covers marked content, forms, XObject `/OC`, printable annotations and OCMDs (all
groups an OCMD names count, ignoring its policy). Resource dictionaries are not used: they
routinely list layers the content never draws. Measured cost on Node: ~0.1 s per real A0
file, 0.5 s for an 11-page A4 file. It is a minor change because `pages` is optional:
stored 1.0.x facts keep validating and pricing as before, and `verifyFacts` compares 1.0.x
facts with 1.1.0 ones on page count, layer ids and blocking errors only. Pricing per-size
sheets by usage stays a future major.

**D-12 Not implemented yet.** The R2 ByteSource is typed against a minimal structural
interface and untested; add a test before the analysis service relies on it.
Printing an owner-password file is deferred: pdf-lib cannot rewrite encrypted files, so
`writePrintJobPdf` returns `UNSUPPORTED_ENCRYPTION` and the print app must refuse the line
and refund it automatically (safe; such files can be ordered because they open without a
password). Real files will show how common this is before a qpdf fallback is worth it.

**D-14 No browser package (module vs app).** Anything that can change facts, price or
plan lives in the module under the parity tests; anything that only changes how analysis
feels lives in the app (docs/architecture.md). So `pattern-browser` was removed:
`fileByteSource` and a no-options `createPdfjsReader()` moved into `pattern-pdfjs`, and the
worker entry, message protocol, progress, cancellation and the first-page preview are
storefront code. The reader loads pdf.js's **legacy** build and its worker module in every
runtime, so pdf.js parses in-thread everywhere (Node, a browser Web Worker, workerd) with
one code path. Side effect inside a Web Worker: pdf.js posts one
`{ sourceName: 'worker', action: 'ready' }` message to the page and listens on `self` for
messages addressed to it; worker message protocols must tag their own messages.

**D-15 SHA-256 in plain TypeScript.** hash-wasm compiles WebAssembly from bytes at run time,
which Cloudflare Workers forbid (`Wasm code generation disallowed by embedder`), and Web Crypto
cannot hash incrementally. `pattern-pdfjs/src/sha256.ts` is a FIPS 180-4 implementation,
checked against the FIPS vectors and against node:crypto over random chunkings. About
100 MiB/s on Node on this machine; a phone is slower but still well ahead of an upload.

**D-17 Pricing belongs to the shop, not the module.** The module exposes everything about
a PDF a customer needs to choose what to print (facts, suggested classification,
validation, the plan) and how many sheets that is (`countSheets`). Price per sheet, minimum
charge, VAT, currency, discounts, shipping and the copy maximum are cart concerns owned by
the shop, so pricing-policy changes (e.g. the open question of a minimum per line or per
order) need no module release. This removes `priceLine`, `PricingSettings`,
`PriceBreakdown`, `PriceResult` and `validateSelection`'s `limits`. As in the spec,
`countSheets(facts, selection)` and `planPrint(facts, selection)` validate themselves and
return errors as values (`SheetCountResult`, `PlanResult`); both are built from one internal
plan, so the shop's `sheetsTotal` always equals the plan's. The print app compares the
plan's `sheetsTotal` with the order line instead of re-pricing. Removed before any release,
so it ships in 1.1.0.

**D-18 A0 only (1.1.0).** The shop prints on A0 and nothing else, so a page must be A0
within ±2 mm (either way up); any other page is blocking `PAGE_NOT_A0`, alongside the
existing `PAGE_LARGER_THAN_A0`. Size classes are now `A0 | HOME_PRINT | OTHER | OVERSIZE`
(1.0.x had `A0_FIT` for anything up to A0). A4/Letter pages keep the `HOME_PRINT_PAGES`
warning so the UI can explain them. Consequence to watch with real files: a pattern whose
last page is a part-A0 strip, or a page trimmed a few mm short, is not orderable; the
tolerance is the one constant `A0_TOLERANCE_TENTH_MM`.

**D-16 Parity runners.** `npm run parity` runs every fixture in Node, in a module Web Worker
in headless Chromium (Playwright; locally falls back to an installed Chrome where Playwright
ships no build, e.g. macOS 13) and in workerd (Miniflare 3, the last line that runs on
Node 20; it bundles a mid-2025 workerd). Each writes `tools/parity/out/<runtime>.json`;
any byte difference fails. CI runs it on every pull request and release tag.
