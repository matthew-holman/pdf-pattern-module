# pdf-pattern-module (sewprinty-pattern)

Turns a sewing-pattern PDF into **facts, a layer classification, a validated selection, a
print plan with its sheet count**, with the same answer in the browser, Cloudflare Workers
and Node.

```ts
import { analysePdf, suggestClassification, countSheets, planPrint } from '@sewprinty/pattern-core'
import { createPdfjsReader, fileByteSource } from '@sewprinty/pattern-pdfjs'

const result = await analysePdf(fileByteSource(file), createPdfjsReader(), { maxBytes })
if (result.ok) {
  const suggestion = suggestClassification(result.facts)        // customer confirms/corrects
  const counted = countSheets(result.facts, selection)       // validates first
  if (counted.ok) shopPrice(counted.count.sheetsTotal)         // pricing is the shop's
  const planned = planPrint(result.facts, selection)          // print app: the jobs to print
}
```

- Design: [docs/architecture.md](docs/architecture.md)
- Rules 1.x: [docs/rules.md](docs/rules.md)
- Spec gaps and decisions: [docs/decisions.md](docs/decisions.md)
- Tests and fixtures: [docs/testing.md](docs/testing.md)

```bash
npm install && npm test && npm run typecheck
```
