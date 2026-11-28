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
| `validateSelection(facts, selection)` must check `copies ≤ settings.maxCopies` but takes no settings | Optional third arg (D-2) |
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

**D-2 maxCopies in validation.** Signature is
`validateSelection(facts, selection, limits?: { maxCopies: number })`. `priceLine`
always passes its settings, so a charged price can never exceed `maxCopies`. The shop
API should pass settings on cart writes too. Without limits, only "integer ≥ 1" is checked.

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
chunks and checks the abort signal between them. The pdfjs adapter uses hash-wasm.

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

**D-12 Not implemented yet.** Cross-runtime parity in a Playwright Web Worker and in
workerd (the `tools/parity` Node runner produces the canonical JSON they must match),
the R2 ByteSource is typed against a minimal structural interface and untested, and
the first-page preview is implemented but only type-checked (no browser test run).
