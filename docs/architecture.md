# Architecture

## Shape

```
sewprinty-pattern/                (this repo; consumed as a git submodule pinned to vX.Y.Z)
  packages/
    core/      @sewprinty/pattern-core      types, rules 1.x, six functions, rulesFor()
    pdfjs/     @sewprinty/pattern-pdfjs     createPdfjsReader(), SHA-256, ByteSources (file, fs, R2)
    print/     @sewprinty/pattern-print     writes one PDF per PrintJob (pdf-lib), checks layer visibility
    fixtures/  @sewprinty/pattern-fixtures  fixture corpus, generator, golden test runner
  tools/parity/                             test tool, not a package:
    browser/                                  worker entry + Playwright runner (headless Chromium)
    workerd/                                  Workers script + Miniflare runner
    run.ts                                    runs node, browser, workerd; fails unless byte-identical
  docs/                                     this design
```

Dependency direction (arrows = "imports"); nothing points back into a lower box:

```
storefront worker (app) ─┐
print app (app) ─► print ┼──► pdfjs ──► core
fixtures, parity tools ──┘               ▲
shop API (app) ──────────────────────────┘   core only: no PDF reader in the Worker bundle
```

## What belongs in the module and what in the app

**If it can change the facts, the price or the plan, it is in the module**, because the
parity tests must cover it. If it only changes how analysis feels to the customer, it is
app code.

| Piece | Changes output? | Where |
|---|---|---|
| File → ByteSource (`fileByteSource`) | yes: wrong ranges, wrong bytes | `pattern-pdfjs` |
| pdf.js setup: build, in-thread worker, eval off, no fonts, range transport | can | `pattern-pdfjs` `createPdfjsReader()`, no options |
| SHA-256 | yes | `pattern-pdfjs` |
| Worker entry, `new Worker(new URL(...))`, bundling | no | storefront |
| Message protocol (Comlink or plain), progress events, cancel on a new drop | no | storefront |
| First-page preview rendering | no | storefront (the spec puts the preview outside the package) |

The storefront's worker is wiring only, roughly:

```ts
// apps/storefront/…/pdf-analysis.worker.ts
import { analysePdf } from '@sewprinty/pattern-core'
import { createPdfjsReader, fileByteSource } from '@sewprinty/pattern-pdfjs'

const reader = createPdfjsReader()
let current: AbortController | null = null

self.onmessage = async (e: MessageEvent<{ type: 'analyse'; file: File; maxBytes: number }>) => {
  if (e.data?.type !== 'analyse') return // pdf.js posts/listens on self too: tag your messages
  current?.abort()
  const controller = (current = new AbortController())
  const result = await analysePdf(fileByteSource(e.data.file), reader, {
    maxBytes: e.data.maxBytes,
    signal: controller.signal,
    onProgress: (p) => self.postMessage({ type: 'progress', ...p }),
  })
  if (current === controller) self.postMessage({ type: 'result', result })
}
```

`tools/parity/browser` runs the same `createPdfjsReader()` and `fileByteSource` path in a
real module Web Worker, so the storefront's worker cannot drift from what was tested.

## Ports (hexagonal core)

The core never touches a runtime. Everything runtime-specific enters through two ports
defined in `packages/core/src/ports.ts`:

- **`ByteSource`** — `{ size; read(offset, length): Promise<Uint8Array> }`.
  Browser: `File.slice()`; Node: `fs.FileHandle.read`; backend: R2 ranged reads.
  Helpers live in `pattern-pdfjs`: `fileByteSource` (File/Blob), `fileHandleByteSource`,
  `memoryByteSource`, `r2ByteSource` (untested until the analysis service exists).
- **`PdfReader`** — what the core needs from a PDF library:
  - `open(source, signal)` → `{ ok: true, doc } | { ok: false, reason: 'ENCRYPTED' | 'DAMAGED' }`
  - `doc.pageCount`, `doc.permissionsRestricted`
  - `doc.getPageGeometry(n)` → effective box (CropBox already clipped to MediaBox) in
    points, `/Rotate`, `UserUnit`. The core applies UserUnit, rotation and rounding.
  - `doc.getLayerUsage(n)` → the OCG refs page *n*'s print content uses (since 1.1.0).
  - `doc.getOptionalContent()` → OCGs in `/OCGs` order with `{ num, gen }` refs, raw
    names, default visibility, and the raw `/Order` tree; `null` when there are none.
  - `createSha256()` → an incremental hasher. Hashing sits on the reader port because
    the core may not use `crypto` globals; the pdfjs adapter uses its own plain-TypeScript
    SHA-256 (runtime WebAssembly is forbidden in Workers).

Swapping the reader (e.g. a WASM library on the backend) must not change any output;
the fixture suite is the proof. All interpretation (rounding, size classes, layer ids,
NFC, issue ordering) is in the core so a new reader only has to report raw values.

## The six functions

| Function | Reads bytes | Browser | Shop API | Print app |
|---|---|---|---|---|
| `analysePdf(source, reader, options?)` | yes (async) | on drop | no (later: backend) | on the downloaded file |
| `suggestClassification(facts)` | no | yes | no | no |
| `validateSelection(facts, selection, limits?)` | no | before add to cart | every cart write, checkout | before printing |
| `priceLine(facts, selection, settings)` | no | live price | charged price | confirm charge |
| `verifyFacts(stored, actual)` | no | no | no | yes |
| `planPrint(facts, selection)` | no | preview (optional) | no | yes |

`priceLine` always runs `validateSelection` first and returns its errors.
`rulesFor(version)` returns the same six functions bound to a rules major, so the print
app can load the previous major beside the current one.

## Type families

- **Facts** (`PdfFacts`) — what the file is; re-derivable from the bytes.
- **Suggestion** (`LayerClassification` from the heuristic) — never stored unconfirmed.
- **Choice** (`PrintSelection`) — the only thing the browser sends; carries intent.
- **Settings** (`PricingSettings`) — snapshotted on each order line with `settingsVersion`.
- **Outputs** (`PriceResult`, `PrintPlan`, `VerificationResult`) — carry `rulesVersion`.

All are JSON-safe (no `undefined` inside arrays, no Dates, no Maps, integers only).

## Print app sequence (per order line)

1. `analysePdf(downloaded)` → `actual`
2. `verifyFacts(stored, actual)` — any mismatch → refund
3. `priceLine(stored, selection, settingsSnapshot).totalOre` must equal the charge
4. `planPrint(stored, selection)` → `writePrintJobPdf` per job → `checkPrintJobPdf` → printer

Invariant: Σ `job.sheets` × `copies` = `priceLine(...).sheetsTotal`.

## Runtime targets

ES modules, ES2022, no Node/DOM types in the core public API. Runs in browsers (Web
Worker), Node 20+ and workerd. Nothing is published to npm; consumers add
`vendor/sewprinty-pattern/packages/*` to their workspace globs and import the packages
by name. Each package exposes a `source` export condition pointing at `src/index.ts`
for bundlers/tests and `dist/` for plain Node.
