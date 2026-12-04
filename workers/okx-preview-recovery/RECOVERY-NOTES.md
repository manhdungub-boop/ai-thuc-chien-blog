# OKX Preview Worker recovery snapshot

## Provenance
- Captured from Cloudflare Worker `okx-ai-agent-preview` deployed version `25eff628-bfd5-4b36-9286-311cfc5b45a5`.
- Cloudflare deployment: `cc49b360-914d-43fa-b21d-a7dbce9877d6`.
- Captured at 2026-12-04; deployed source was Dashboard-managed, not present in the previously inspected blog branches.
- Exact bundled module is preserved in `okx-demo-worker-cloudflare.js` on this branch. The bundle is about 290 KB; Cloudflare returned one JavaScript module and no source map.
- This branch is for source recovery and review only. It is not deployed and does not change Production.

## Findings
- Cloudflare Access reviewer authentication was proven by the authenticated health endpoint response.
- Account endpoint currently reports `ACCOUNT_READ_BALANCE_TYPEERROR`.
- Deployed code calls the private, read-only `GET /api/v5/account/balance` endpoint through `https://openapi.okx.com`.
- The signer creates the OKX HMAC-SHA256 request signature and sets the demo header `x-simulated-trading: 1`.
- Response validation requires HTTP 200, JSON content type, a body no larger than 256 KiB, JSON with `code === "0"`, an array `data`, and exactly one balance row with a `details` array.
- The account route wraps the balance operation and currently logs only the stage and exception name. It does not log the exception message or fetch/response stage. Therefore the precise TypeError origin is not yet established.
- A native `TypeError` could originate during the fetch/runtime boundary or response handling; it is not evidence by itself that the API key is invalid. Do not change the official API host without new evidence.

## Next safe step
1. Recover/recreate maintainable source modules (the dashboard bundle has no source map).
2. Add narrow, secret-free diagnostics around signer completion, fetch start/failure, HTTP status, content type, and JSON parse/validation stage.
3. Never log API keys, signatures, passphrases, CSRF values, raw account response bodies, or private balance values.
4. Test only read-only GET requests in a separate Preview revision. Keep the current deployment untouched until a separate candidate is reviewed.

## Safety gates
- Do not enable order writes. Keep `OKX_DEMO_ORDER_WRITES_ENABLED=false`.
- No POST, order submission, approval, transfer, withdrawal, or real-money trading tests.
- Do not deploy this recovered bundle or any patch to Production.
