# Fulfillment report

`.github/workflows/fulfillment-report.yml` runs this on every pull request. It reports and never blocks: no rule requires it.

Run it locally after `npm ci`:

```bash
bash scripts/fulfillment-check/run.sh
```

It builds a standalone server (`FULFILLMENT_CHECK_STANDALONE=1 npm run build`; the flag is unset on Vercel, so deployments are unchanged), then:

1. **Function traces** (`trace.mjs`). Each of the four routes that render a PDF must trace `@pdf-lib/fontkit` and the four vendored fonts, and the engine must load from a folder that holds only that route's traced files. This is the Nov 6 2026 production failure.
2. **Buyer journey over HTTP** (`journey.mjs`). It copies the standalone server to a temporary folder outside the project, where Node cannot borrow a package from the project's `node_modules`, and starts it with a throwaway signing key. `paypal-stand-in.mjs` stands in for the PayPal sandbox and throws on any request to the live host. The journey checks:
   - the home page renders;
   - free issuance gives a signed link, and the link downloads a PDF, including emoji and Chinese text;
   - text the fonts cannot draw gets HTTP 400 and no link;
   - a forged link and a missing token are refused;
   - for both paid tiers, the order is created, and capture returns a link that downloads that tier's PDF;
   - an underpaid capture, a capture for another tier, a pending capture, a free-tier capture and an order ID with URL syntax get no link.

On GitHub, both parts write a table to the job summary. Exit 1 means a step failed; exit 2 means the build or the server didn't start.

## What it caught

FLEET-698 broke the code on purpose nine times. The Vercel build stayed green for all nine. This report went red for all nine. `npm test` caught seven, but it ran on no pull request before this workflow. Only this report caught the two trace breaks: the Nov 6 regression (PR #10 undone), and the font engine left out of the paid-capture route only. The second one passes the HTTP journey too, because a standalone build merges every route's traces, so the per-route trace check is what catches it.

## Limits

- The stand-in is not PayPal. It proves the server checks what PayPal returns, not that PayPal accepts our requests. A real sandbox checkout still needs sandbox credentials (README, "Configure PayPal and deployment").
- A standalone build is close to a Vercel function but isn't one. The preview deployment remains the real test of a deploy.
- The webhook route isn't exercised. Its signature check calls PayPal, and the stand-in doesn't model it.
