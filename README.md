# pdf-pattern-module (sewprinty-pattern)

Turns a sewing-pattern PDF into **facts, a layer classification, a validated selection, a
price in öre and a print plan**, with the same answer in the browser, Cloudflare Workers
and Node.

```ts
import { analysePdf, suggestClassification, priceLine, planPrint } from '@sewprinty/pattern-core'
import { createPdfjsReader, byteSourceFromBlob } from '@sewprinty/pattern-pdfjs'

const result = await analysePdf(byteSourceFromBlob(file), createPdfjsReader(), { maxBytes })
if (result.ok) {
  const suggestion = suggestClassification(result.facts)        // customer confirms/corrects
  const price = priceLine(result.facts, selection, settings)   // validates first
  const plan = price.ok ? planPrint(result.facts, selection) : null
}
```

- Design: [docs/architecture.md](docs/architecture.md)
- Rules 1.x: [docs/rules.md](docs/rules.md)
- Spec gaps and decisions: [docs/decisions.md](docs/decisions.md)
- Tests and fixtures: [docs/testing.md](docs/testing.md)

```bash
npm install && npm test && npm run typecheck
```
