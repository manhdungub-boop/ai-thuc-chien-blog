# Isolated OKX read-only balance diagnostic Preview

This configuration targets a **separately named** Cloudflare Worker, `okx-ai-agent-preview-diagnostic-20261204`. It does not target or overwrite the active `okx-ai-agent-preview` Worker and is not a Production deployment.

## Diagnostic architecture

- The entrypoint is `okx-demo-balance-diagnostic-worker.mjs`, a standalone Worker that implements only one fixed private REST request: `GET /api/v5/account/balance`.
- It does not import the trade execution runtime, order signer, order coordinator, Durable Objects, D1, KV, queues, or cron handlers.
- It rejects every route except `/api/diagnostics/okx/balance` and rejects every method except GET.
- It requires a dedicated bearer secret and a separate OKX Demo API key with **Read permission only**.
- It signs only the fixed balance GET path and sends the OKX demo header `x-simulated-trading: 1`.
- The response contains only diagnostic metadata and asset currency codes. It does not return balances, equity, positions, or raw OKX response bodies.
- Diagnostic logs contain only a bounded stage, HTTP status when available, and sanitized exception class. They never include secrets, headers, signatures, response bodies, account values, or exception messages.

## Isolation and safety

- Worker name: `okx-ai-agent-preview-diagnostic-20261204`.
- Both `OKX_DEMO_EXECUTION_ENABLED=false` and `OKX_DEMO_ORDER_WRITES_ENABLED=false` are required by the Worker and configured at top-level and Preview.
- The Worker returns 503 if either execution flag is not exactly `false`.
- `workers_dev=false` and `preview_urls=false`: public workers.dev and Preview URLs are disabled.
- No routes, custom domains, Durable Objects, migrations, cron triggers, or production resources are configured.
- No secrets or credential values are stored in the repository or Wrangler config.

## Required secrets (must be added only after billing and access gates pass)

1. `OKX_DIAGNOSTIC_BEARER_TOKEN`: a unique random token of at least 32 characters, stored as a Worker secret.
2. `OKX_DEMO_API_KEY`, `OKX_DEMO_SECRET_KEY`, `OKX_DEMO_PASSPHRASE`: credentials for a dedicated OKX Demo API key with **Read only** permission; no Trade, Withdraw, or Transfer.

Do not reuse the existing API key with Trade permission. Never paste secret values into chat, source control, workflow logs, or issue comments.

## Required before any deployment

1. Confirm Cloudflare billing/cost visibility for the correct account. Billable Usage API calls currently return HTTP 403, so the no-cost boundary remains unverified.
2. Confirm that the account's free allowance and resource usage are sufficient; do not enable Pay-as-you-go or create paid resources.
3. Add the three dedicated OKX Read-only secrets and the separate bearer token only to the diagnostic Worker, after the owner confirms they are available.
4. Configure a dedicated custom hostname and Cloudflare Access policy before making the endpoint reachable. The default workers.dev and Preview hostnames remain disabled.
5. Deploy only to `okx-ai-agent-preview-diagnostic-20261204`, never to `okx-ai-agent-preview`.
6. Verify the active Worker's settings and deployment remain unchanged after the isolated diagnostic deployment.
7. Call the diagnostic endpoint only with GET and verify the redacted response. No order endpoints are present in this Worker.

## Current status

- Standalone read-only Worker and focused tests are authored on the isolated GitHub branch.
- Public workers.dev and Preview URLs are disabled.
- No Worker deployment, secret write, custom-domain change, Access-policy change, OKX API call, order request, or Production change has been performed.
- The active `okx-ai-agent-preview` Worker remains separate and unchanged by these branch-only changes.
- Deployment remains blocked by billing visibility and missing dedicated Read-only credentials/bearer secret.

## CI validation

The focused GitHub Actions workflow checks the standalone Worker syntax, the retained account-client candidate syntax, Wrangler `4.135.0` deploy dry-run, and Node.js tests. It does not deploy the Worker or call OKX.
