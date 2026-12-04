# OKX read-only balance diagnostic candidate

The deployable diagnostic entrypoint is `okx-demo-balance-diagnostic-worker.mjs`. It is intentionally separate from the full execution Worker.

## Scope

- One fixed request only: `GET /api/v5/account/balance` on OKX Demo.
- Dedicated OKX API key with Read permission only.
- Dedicated bearer token for the diagnostic endpoint.
- No order placement, order amendment, cancellation, transfer, withdrawal, strategy execution, Durable Objects, D1, KV, or scheduled tasks.
- Both execution flags must remain exactly `false`.
- Response contains only status metadata and currency codes, never account amounts or raw exchange payloads.

## Diagnostic stages

- `request_signing`: HMAC signing failed.
- `fetch`: outbound request failed or timed out.
- `response_metadata`: response status/metadata was invalid.
- `content_type_validation`: response was not JSON.
- `response_body_read`: response body read failed.
- `json_parse`: response was not valid JSON.
- `okx_envelope_validation`: OKX response did not match the expected success envelope.

Each failed request emits exactly one redacted event. No credentials, headers, signatures, response body, balances, or exception messages are logged.

## Deployment gates

Do not deploy until Cloudflare billing visibility/cost boundaries are confirmed, a dedicated Read-only OKX Demo key and bearer secret are available, and a protected custom hostname with Cloudflare Access is configured. Public workers.dev and Preview URLs are disabled. The diagnostic config has no route or domain attached.

No Production change, live trade, or order write is authorized by this diagnostic candidate.
