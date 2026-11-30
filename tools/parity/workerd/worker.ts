/** Parity entry for workerd (the Cloudflare Workers runtime): POST the inputs, get the JSON. */
import { runAll, type ParityInput } from '../shared.js'

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const inputs = (await request.json()) as ParityInput[]
      return new Response(await runAll(inputs), { headers: { 'content-type': 'application/json' } })
    } catch (err) {
      return new Response(String((err as Error)?.stack ?? err), { status: 500 })
    }
  },
}
