# OKX Preview Worker recovery snapshot

- Captured from Cloudflare Worker `okx-ai-agent-preview` deployed version `25eff628-bfd5-4b36-9286-311cfc5b45a5`.
- Cloudflare deployment: `cc49b360-914d-43fa-b21d-a7dbce9877d6`.
- Captured at 2026-12-04; deployed source was Dashboard-managed, not present in the previously inspected blog branches.
- This branch preserves the exact bundled module for review only. It is not deployed and does not change Production.
- Account endpoint currently reports `ACCOUNT_READ_BALANCE_TYPEERROR`; the deployed source wraps the balance request and logs only stage + error type.
- Next safe step: add narrow, secret-free diagnostics around fetch, response metadata and JSON parsing; test GET-only in a separate Preview revision.
- Do not enable order writes. Keep `OKX_DEMO_ORDER_WRITES_ENABLED=false`.
