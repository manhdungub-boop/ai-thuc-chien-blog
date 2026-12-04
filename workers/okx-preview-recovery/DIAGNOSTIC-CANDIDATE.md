# Isolated OKX balance-read diagnostics candidate

This file documents the recovered `src/okx-demo-worker-account-client.js` module with narrowly scoped diagnostic logging.

## Diagnostic contract
- Emits one diagnostic event per failed request: a fixed event name, the precise failing stage, the endpoint path without query parameters, and a sanitized exception class name.
- Does **not** currently emit HTTP status, MIME type, response content length, raw response bodies, request headers, signatures, passphrases, API credentials, account balances, or exception messages.
- The stage and path fields are bounded; the exception class is reduced to alphanumeric characters and truncated to 32 characters.
- Preserves GET-only request method, existing endpoint constants, demo header, response size limits, and validation behavior.
- The response parser reports stage transitions to the outer request wrapper; the outer wrapper emits the single final diagnostic event. This avoids duplicate events and prevents parser failures from being mislabeled as a generic response-received failure.

## How to interpret the next Preview log
- `request_signing`: failure while producing the HMAC signature.
- `fetch`: failure at the outbound fetch boundary (including redirect/network/runtime failures).
- `response_received`: the fetch completed; response processing then began.
- `response_metadata`: response object/status/header access failed.
- `content_type_validation` / `content_length_validation`: response headers did not meet expected format.
- `response_body_read`: body stream/arrayBuffer read failed.
- `json_parse`: response body was not valid JSON.
- `okx_envelope_validation`: JSON did not match the expected OKX success envelope.

## Latest diagnostic correction (2026-12-04)
- The parser now passes its current stage to the outer request wrapper; each failed request produces one precise diagnostic event rather than a parser event plus a misleading outer `response_received` event.
- The test suite asserts exactly one event for a response-body TypeError and confirms the generic `response_received` stage is not emitted for that failure.
- GitHub Actions run [47388179812](https://github.com/manhdungub-boop/ai-thuc-chien-blog/actions/runs/47388179812) completed successfully after the correction.

## Release gate
Do not deploy this candidate to the active Worker. First run static checks and unit tests, then deploy only to `okx-ai-agent-preview-diagnostic-20261204` after confirming billing visibility, Preview-only Read-only credentials, and separate Durable Object namespaces. Keep both `OKX_DEMO_EXECUTION_ENABLED=false` and `OKX_DEMO_ORDER_WRITES_ENABLED=false` in the diagnostic Worker.

## Focused tests
- `okx-demo-worker-account-client.diagnostic-candidate.mjs` is an isolated importable copy of the candidate module with only the minimal bundle helpers supplied.
- `okx-demo-worker-account-client.diagnostic.test.mjs` adds three Node built-in tests: successful read-only GET/header passthrough, fetch-boundary TypeError redaction, and response-body TypeError stage attribution.
- Two additional tests verify the diagnostic Worker's distinct name, false execution flags, and separate Durable Object declarations.
- All five tests passed in GitHub Actions run [47387385737](https://github.com/manhdungub-boop/ai-thuc-chien-blog/actions/runs/47387385737).
- The full candidate bundle `okx-demo-worker-cloudflare.diagnostic-candidate.js` was assembled by replacing only the recovered account-client module with the instrumented candidate.
- Static tests use mocked responses. They do not validate real OKX connectivity, credentials, or live account data.
- The candidate does not modify the signer implementation; the recovered bundle preserves the demo HMAC signer and simulated-trading header.

## Runtime status (last read-only check)
- The active Worker is `okx-ai-agent-preview` in the correct isolated Cloudflare account.
- Its observed vars remain `mode=demo`, `OKX_DEMO_EXECUTION_ENABLED=true`, and `OKX_DEMO_ORDER_WRITES_ENABLED=false`. No settings were changed by this diagnostic branch.
- Cloudflare returned no event rows and no invocation records for the queried 24-hour telemetry window; this does not establish that the prior TypeError is resolved.
- Worker settings show Logpush disabled and no Tail Consumers configured, so stage-specific logs from the candidate are not yet available at runtime.
- Billing Usage and billable-usage API checks returned HTTP 403; cost limits for creating another Worker are not verified.
- No Worker deployment, secret write, order request, or Production change was performed.
