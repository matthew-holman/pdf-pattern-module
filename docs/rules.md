# Rules 1.x (normative)

`RULES_VERSION = 1.1.0`. This file restates the specification's rules in the exact form
the code implements. Where the spec left a choice open, the choice is marked **[D-n]**
and explained in [decisions.md](decisions.md).

## 1. Analysis (`analysePdf`)

Steps run in order. Steps 1–3 stop analysis and return `{ ok: false, error }`.

1. **Size limit.** `source.size > maxBytes` → `FILE_TOO_LARGE`, no bytes read.
2. **Header.** The first 1,024 bytes (or the whole file if shorter) must contain
   `%PDF-`, else `NOT_PDF`.
3. **Open** through the `PdfReader`:
   - user password required → `ENCRYPTED`
   - parse failure → `DAMAGED` (also when a page or the layer data later fails to read)
   - zero pages → `NO_PAGES`
   - opens but encrypted with permissions (owner password only) → warning
     `PERMISSIONS_RESTRICTED`
4. **Hash.** SHA-256 over the whole file, in 4 MiB (4,194,304-byte) chunks, through
   the reader's incremental hasher, concurrently with steps 5–7. Lowercase hex.
5. **Page geometry**, per page:
   - effective box = CropBox ∩ MediaBox (MediaBox if no CropBox) — reported by the reader
   - `tenths = |box side in pt| × UserUnit × 254 / 72`, computed in that order
   - `/Rotate` 90 or 270 (after normalising to 0–359) swaps width and height
   - round once, half away from zero, to an integer of tenths of a mm
6. **Size class**, per page, first match wins (values in tenths of mm). The shop prints
   A0 only, so every page must be A0 **[D-18]**:
   - `OVERSIZE` — fits neither `w ≤ 8430 ∧ h ≤ 11910` nor `w ≤ 11910 ∧ h ≤ 8430`
     (A0 841 × 1,189 mm + 2 mm per dimension **[D-4]**). Raises blocking
     `PAGE_LARGER_THAN_A0 { pages }`.
   - `A0` — `|w − 8410| ≤ 20 ∧ |h − 11890| ≤ 20` in either orientation.
   - `HOME_PRINT` — `|w − W| ≤ 30 ∧ |h − H| ≤ 30` in either orientation, for
     A4 (2100 × 2970) or Letter (2159 × 2794). Raises warning `HOME_PRINT_PAGES { pages }`
     (so the UI can say it looks like the home-print file) and counts as not A0.
   - `OTHER` — any other size (A1, a part-A0 last page, …).
   - `HOME_PRINT` and `OTHER` pages raise blocking `PAGE_NOT_A0 { pages }`.
7. **Layers**, from the document's optional content properties:
   - `layers` in `/OCGs` order; `layerId = "<num>R<gen>"` (e.g. `12R0`)
   - `name` = decoded `/Name`, `String.prototype.normalize('NFC')`, nothing else changed
   - `defaultVisible` from the default configuration (`/BaseState`, `/ON`, `/OFF`)
   - `pages` (since 1.1.0): the pages, ascending, whose `print` content uses the layer —
     marked content (also inside form XObjects), XObjects with their own `/OC`, printable
     annotations with `/OC`; an OCMD counts for every group it names (including in a
     `/VE` expression). Being listed in a page's resources is not use. `[]` = drawn on no
     page (e.g. a stale copy Illustrator left behind) → warning `UNUSED_LAYERS { layerIds }`
   - `layerTree` from `/Order`; a nested array starting with a string becomes a group
     with that label, otherwise label `null`. Entries that are not known OCGs are
     dropped; empty groups are kept. No `/Order` → flat list of all layers **[D-7]**.
   - no OCGs → warning `NO_LAYERS`, `layers = []`, `layerTree = []`

Issue ordering is fixed: `blockingErrors = [PAGE_LARGER_THAN_A0, PAGE_NOT_A0]`;
`warnings = [PERMISSIONS_RESTRICTED, HOME_PRINT_PAGES, NO_LAYERS, UNUSED_LAYERS]` (each present or not).
`pages` lists are 1-based and ascending.

Cancellation: `options.signal.aborted` is checked before opening, between pages and
between hash chunks; an aborted analysis returns `{ ok: false, error: { code: 'ABORTED' } }`
**[D-3]**. Progress: `onProgress({ phase: 'pages' | 'hash', done, total })`.

Page usage is recorded but does not change the plan in 1.x: a selected size still prints
on every page (planning or counting by usage would be a major change).

## 2. Classification heuristic (`suggestClassification`)

Normalise: NFC → lowercase → collapse runs of whitespace to one space → trim.
Keyword rules match **whole words**: a keyword (or phrase) must not be preceded or
followed by a Unicode letter or digit. Per layer, first match wins:

0. **Unused** (1.1.0) — `pages` is `[]` → `ignored`, whatever the name. Facts from 1.0.x
   have no `pages` and skip this rule.

1. **Group hint** — any ancestor group label contains a whole word from
   `size, sizes, storlek, storlekar, str` → `size`.
2. **Ignored** — name contains `tile, tiling, grid, a4, letter, print at home,
   utskrift hemma` → `ignored`.
3. **Shared** — name contains `text, info, legend, title, logo, label, notch, grain,
   grainline, trådriktning, markering, all sizes, alla storlekar, test square,
   kontrollruta` → `shared`.
4. **Size** — strip one leading `size | storlek | taille | str | str.` (followed by
   whitespace, a digit or end), then the remainder is entirely one of:
   - letter size: `xxs 2xs xs s m l xl xxl 2xl xxxl 3xl xxxxl 4xl xxxxxl 5xl`
   - integer 0–24 (US women's, plus `00`; added in 1.1.0), 30–64 (adult) or 44–176
     (child, cm); no leading zeros otherwise (`007` is not a size)
   - child pair `a/b` (spaces allowed around `/`), both 44–176
   - letter-size range `a-b`, `a–b` or `a/b` of two letter sizes, e.g. `s-m`, `l-xl`,
     `xxs-xs` (spaces allowed around the separator; added in 1.1.0)
   - letter or number + qualifier: cup `a`–`h` (one or two letters, e.g. `dd`),
     optionally followed by `cup` or preceded by `cup`; or one of `tall, short, petite,
     regular, long, curvy, plus`. Example: `38 c cup`, `38c`, `m tall` → `size`.
5. Otherwise → `shared`.

Output arrays keep the PDF's layer order. The heuristic is advisory; only the
customer-confirmed classification is stored, so heuristic changes are patch bumps.

## 3. Selection validation (`validateSelection`)

Returns **every** failure, in this order (each code at most once, with offending
`layerIds` in first-seen order):

1. `MALFORMED_SELECTION` — the selection is not the documented JSON shape; nothing else
   is checked **[D-5]**
2. `FILE_NOT_ORDERABLE` — `facts.blockingErrors` non-empty
3. `FACTS_OUTDATED` — major of `facts.rulesVersion` ≠ the rules' major
4. Partition of `facts.layers` over size ∪ shared ∪ ignored:
   `UNKNOWN_LAYER` (not in facts), `DUPLICATE_LAYER` (appears more than once across
   the three arrays), `UNCLASSIFIED_LAYER` (in facts, in none)
5. `NOT_A_SIZE_LAYER` — a selected id that is not in `sizeLayerIds`;
   `SIZE_LAYER_UNUSED` (1.1.0) — a selected size whose `pages` is `[]` (it would print
   nothing; 1.0.x facts have no `pages` and skip this);
   `DUPLICATE_LAYER` — a selected id listed twice (merged into the same code as 4)
6. `NO_SIZE_SELECTED` — `sizeLayerIds` non-empty and no valid size selected
7. `SPLIT_NEEDS_TWO_SIZES` — `per_size` with fewer than two distinct selected sizes
   (this also rejects `per_size` on a file with no size layers)
8. `COPIES_OUT_OF_RANGE` — `copies` is not a positive (safe) integer. The maximum is shop
   policy and the shop checks it **[D-17]**

## 4. Sheet count (`countSheets`)

Validates first (otherwise `{ ok: false, errors }`), then returns
`{ ok: true, count: { rulesVersion, sheetsPerCopy, copies, sheetsTotal } }`:

```
sheetsPerCopy = Σ job.sheets          = pageCount × (together ? 1 : selected sizes)
sheetsTotal   = sheetsPerCopy × copies
```

It is computed from the same internal plan `planPrint` returns, so what the shop charges
for is what is printed. The module counts sheets; it does not price them. Money, VAT,
minimum charges, currency, shipping and the copy maximum are the shop's **[D-17]**.

## 5. Verification (`verifyFacts(stored, actual)`)

1. `sha256` differs → `[{ field: 'sha256' }]`, stop.
2. Same major **and** minor → compare `byteSize, pageCount, pages, layers, layerTree,
   warnings, blockingErrors` exactly (canonical JSON) **[D-6]**.
3. Same major, `actual` minor newer → compare only `pageCount`, the **set** of layer ids
   (`field: 'layers'`, sorted id lists) and `blockingErrors`.
4. Anything else (different major, `actual` older) → `[{ field: 'rulesVersion' }]` **[D-6]**.

`verifyFacts(f, f)` is always `{ ok: true }`.

## 6. Print planning (`planPrint`)

Validates first (otherwise `{ ok: false, errors }`), then returns `{ ok: true, plan }`.
The plan carries `sheetsPerCopy` (Σ `job.sheets`) and `sheetsTotal` (× `copies`). Layer
lists are in PDF layer order; jobs are in PDF order of their size layer.

- `together`: one job `{ jobKey: 'together', label: 'All selected sizes',
  layersOn: shared ∪ selected sizes, layersOff: everything else }`
- `per_size`: one job per selected size `{ jobKey: layerId, label: layer name,
  layersOn: shared ∪ {that size}, layersOff: everything else }`
- every job: `pages = [1..pageCount]`, `sheets = pages.length`

## 7. Print adapter

Per job, the written PDF sets the default OC configuration to `/BaseState /OFF`,
`/ON layersOn`, `/OFF layersOff`, removes `/Configs` and `/AS`, keeps only `pages`, then
is reopened and its default visibility compared with the plan before printing.
