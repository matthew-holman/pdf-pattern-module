# sewprinty-pattern — working notes for agents

This repo implements **`@sewprinty/pattern-core`** and its adapters: one TypeScript
workspace that turns a sewing-pattern PDF into facts, a layer classification, a
validated selection, a price in öre and a print plan — identically in the browser,
Cloudflare Workers, Node (print app) and a later backend service.

The source of truth is the specification doc "PDF pattern module — specification"
(Claude Docs). The local, normative restatement lives in `docs/`:

| File | What it holds |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Packages, ports, dependency rules, runtime targets, data flow |
| [docs/rules.md](docs/rules.md) | Rules 1.x: analysis, classification heuristic, validation, pricing, verification, planning — the behaviour the code must match |
| [docs/decisions.md](docs/decisions.md) | Spec gaps and contradictions, and how this repo resolved them (read before changing a contract) |
| [docs/testing.md](docs/testing.md) | Fixture corpus, golden tests, property tests, parity |

## Non-negotiable rules

1. **The core is pure.** `packages/core` has zero runtime dependencies and uses no
   `fetch`, file system, `Date`, `Math.random`, globals, DOM or Node types. Its
   `tsconfig` has `lib: ["ES2022"]` and `types: []` to enforce this.
2. **Integers across every API boundary.** Money is integer öre; lengths are integer
   tenths of a millimetre, rounded once, half away from zero. Never return a float.
3. **Errors are values.** Expected problems return coded results. Throw only for bugs
   (a caller breaking a documented precondition).
4. **Deterministic output.** Same input → same JSON, byte for byte. Arrays keep PDF
   order; issue lists keep rule order. Compare outputs with `canonicalJson`.
5. **Rules are versioned.** Any change that can alter facts or price for the same input
   is a **major** `RULES_VERSION` bump; a new optional field or code is **minor**; a
   heuristic/message change with no facts/price change is **patch**. Update
   `packages/core/src/version.ts`, `CHANGELOG.md` and `docs/rules.md` together.
6. **The shop API imports only the core.** Never add a dependency from `core` to
   `pdfjs`, `pdf-lib`, `hash-wasm` or anything else.
7. **Stable codes, no copy.** Error/warning codes are stable strings; user-facing text
   lives in the UI, never in this repo.

## Commands

```bash
npm install
npm test            # vitest: core unit + property tests, golden fixtures, print adapter
npm run typecheck   # tsc --noEmit for every package
npm run fixtures    # regenerate generated fixture PDFs (deterministic bytes)
npm run parity      # canonical JSON of every fixture in Node (diff against other runtimes)
```

Node 20.12+ is the floor. That pins `pdfjs-dist` to **4.10.38**: every 5.x build constructs
`DOMMatrix` at import time and can only polyfill it on Node ≥ 20.16 (`process.getBuiltinModule`).
The pdf.js warnings about `DOMMatrix`/`Path2D` polyfills are harmless — the adapter never renders.
