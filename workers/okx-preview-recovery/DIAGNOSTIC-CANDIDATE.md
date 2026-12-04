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
