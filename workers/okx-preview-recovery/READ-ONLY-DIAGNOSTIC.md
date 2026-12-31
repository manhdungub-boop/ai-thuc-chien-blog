# Isolated OKX Demo read-only balance diagnostic

This is a minimal, isolated diagnostic candidate. It is not the active Preview Worker and is not a Production deployment.

## Scope

- One fixed upstream request: `GET /api/v5/account/balance` against a hard-coded, allowlisted regional host selected by `OKX_API_REGION`.
- One local route: `GET /api/diagnostics/okx/balance`.
- Requires a dedicated bearer token and a separate OKX Demo API key with **Read only** permission.
- Uses `x-simulated-trading: 1`.
- Requires an explicit `OKX_API_REGION`; supported values are `global`, `us-au`, and `eea`. The default is `unset` and fails closed. The host is selected from a fixed allowlist; callers cannot supply a host.
- Confirm the account registration site before setting the region: Global uses `openapi.okx.com`, US/AU uses `us.okx.com`, and EEA uses `eea.okx.com`.
- Requires `OKX_DEMO_EXECUTION_ENABLED=false` and `OKX_DEMO_ORDER_WRITES_ENABLED=false`; otherwise it fails closed.
- Returns asset currency codes and diagnostic metadata only. It does not return balances, equity, positions, or raw upstream response data.
- Bounds response buffering to 256 KiB and aborts upstream requests after five seconds.
- Logs only a stage, optional HTTP status, and sanitized error class.

## Isolation

- Worker name: `okx-ai-agent-preview-diagnostic-20261205`.
- `workers_dev=false` and `preview_urls=false`.
- No routes, custom domains, Durable Objects, D1, KV, queues, cron, or production resources.
- No secret values are stored in Git.
- CI performs syntax checks, Wrangler dry-run, and focused Node tests only. It does not deploy or call OKX.

## Required before deployment

1. Verify Cloudflare account billing and usage visibility. The prior Billing Usage API checks returned HTTP 403, so the no-cost boundary is not yet verified.
2. Confirm free-plan resource allowance and that Pay-as-you-go is not enabled.
3. Confirm the OKX account registration region and set `OKX_API_REGION` to the matching allowlisted value. Do not infer it from physical location.
4. Create a separate OKX Demo API key with **Read only** permission; do not reuse the existing Trade-enabled key.
5. Store its three credentials and a unique bearer token as secrets on this diagnostic Worker only. Never paste secret values into chat or Git.
6. Configure a dedicated hostname and Cloudflare Access policy before exposing the route.
7. Deploy only this separately named diagnostic Worker after all gates pass. Do not alter `okx-ai-agent-preview`, Production, DNS, D1, or live trading configuration.

## Current status

- Source and focused tests are present on this isolated branch.
- No Worker deployment, secret write, hostname change, Access-policy change, OKX API call, order request, or Production change has been performed.
- Demo execution and order-write flags remain false.
