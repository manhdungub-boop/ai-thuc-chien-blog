# Isolated OKX balance-read diagnostics candidate

This file contains only the recovered `src/okx-demo-worker-account-client.js` module with narrowly scoped diagnostic logging.

## Diagnostic contract
- Emits only a stage name, endpoint path without query parameters, HTTP status, MIME type, numeric content length, and exception class.
- Never emits API credentials, request headers, signatures, passphrases, raw response bodies, account balances, or exception messages.
- Preserves GET-only request method, existing endpoint allowlist, demo header, response size limits, and validation behavior.
- No runtime deployment has been performed. This is a review candidate only.

## How to interpret the next Preview log
- `request_signing`: failure while producing the HMAC signature.
- `fetch`: failure at the outbound fetch boundary (including redirect/network/runtime failures).
- `response_metadata`: response object/status/header access failed.
- `content_type_validation` / `content_length_validation`: response headers did not meet expected format.
- `response_body_read`: body stream/arrayBuffer read failed.
- `json_parse`: response body was not valid JSON.
- `okx_envelope_validation`: JSON did not match the expected OKX success envelope.

## Release gate
Do not deploy this candidate to the active Worker. First run static checks and unit tests, then deploy only to a separately named Preview Worker after reviewing the isolated diff and confirming its bindings/DO namespaces are separate. Keep `OKX_DEMO_ORDER_WRITES_ENABLED=false`.


## Focused tests added
- `okx-demo-worker-account-client.diagnostic-candidate.mjs` is an isolated importable copy of the candidate module with only the minimal bundle helpers supplied.
- `okx-demo-worker-account-client.diagnostic.test.mjs` adds three Node built-in tests: successful read-only GET/header passthrough, fetch-boundary TypeError redaction, and response-body TypeError stage attribution.
- The tests are authored but have not been executed in a Node runtime in this session. Do not treat them as passing until run with `node --test workers/okx-preview-recovery/okx-demo-worker-account-client.diagnostic.test.mjs`.
- The account-client candidate does not modify the signer implementation; the original recovered bundle preserves the demo HMAC signer and simulated-trading header.
- No Worker deployment, secret update, or production change was made.


## Automated verification (2026-12-04)
- GitHub Actions run `47353624582`: focused tests passed, 3/3.
- GitHub Actions run `47353760646`: full recovered Worker bundle syntax check passed and focused tests passed, 3/3.
- The first CI attempt failed due to a duplicate `fail2` helper in the test harness; removed the duplicate helper and reran successfully.
- Full candidate bundle `okx-demo-worker-cloudflare.diagnostic-candidate.js` was assembled by replacing only the recovered account-client module with the instrumented candidate.
- Static checks confirm exactly one account-client module, diagnostic logger present, balance GET method retained, simulated-trading header retained, and no obvious PEM/API-key/secret/passphrase literal patterns found.
- These are local/static tests with mocked responses. They do not validate real OKX connectivity or credentials.

## Runtime status
- Cloudflare GET-only verification after CI confirms active deployment is still `cc49b360-914d-43fa-b21d-a7dbce9877d6` / version `25eff628-bfd5-4b36-9286-311cfc5b45a5`.
- Active Worker remains `mode=demo`, `OKX_DEMO_EXECUTION_ENABLED=true`, and `OKX_DEMO_ORDER_WRITES_ENABLED=false`.
- No Worker deployment, secret write, order request, or Production change was performed.
- The full candidate is not yet deployed to a second Preview Worker. Before doing so, create isolated bindings and separate Durable Object namespaces; do not reuse the active Preview's ledger namespace.
