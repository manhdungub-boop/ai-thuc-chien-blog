# Isolated OKX diagnostic Preview

This configuration targets a **separately named** Cloudflare Worker, `okx-ai-agent-preview-diagnostic-20261204`. It does not target or overwrite the active `okx-ai-agent-preview` Worker and is not a Production deployment.

## Isolation and safety
- Uses the recovered Worker bundle with stage-only balance diagnostics; the bundled parser is kept in sync with the tested account-client module.
- Sets both `OKX_DEMO_EXECUTION_ENABLED=false` and `OKX_DEMO_ORDER_WRITES_ENABLED=false` in top-level and Preview vars.
- Uses a separate execution scope identifier: `okx-demo-diagnostic-preview-v1`.
- Declares SQLite Durable Object classes for `OKX_DEMO_LEDGER` and `OKX_DEMO_EXECUTION_LEDGER`; the new Worker must receive its own namespaces.
- Does not reuse the active Preview Worker's Durable Object namespace IDs.
- Does not include OAuth client secrets, OKX credentials, Access tokens, CSRF tokens, or any other secret values.
- Does not configure cron triggers or Production routes.
- Disables both the public `workers.dev` hostname and Worker Preview URLs (`workers_dev=false`, `preview_urls=false`). No public endpoint is created by this config.

## Required before an actual diagnostic Preview deploy
1. Confirm Wrangler 4.135.0 or later and run a dry-run build using this config.
2. Confirm Cloudflare billing/usage visibility for the correct account before creating or deploying another Worker. The latest Billing Usage and billable-usage API checks returned HTTP 403, so the no-cost boundary is not yet verified.
3. Deploy only to `okx-ai-agent-preview-diagnostic-20261204`, never to `okx-ai-agent-preview`, and only after the owner authorizes a least-privilege Cloudflare API token for the runner. Store the token only as a GitHub Actions secret; never commit it.
4. Before enabling any hostname, attach a dedicated custom domain and enforce Cloudflare Access on that hostname. Public `workers.dev` and Preview URLs are disabled in this candidate; do not re-enable them as a shortcut.
5. Use a dedicated Preview-only OKX API key with **Read permission only** if private GET diagnostics are needed. Do not copy the existing API key with Trade permission into the diagnostic Worker.
6. Verify the new Worker's Durable Object bindings point to new Preview-specific namespaces and confirm the active Worker's deployment/settings remain unchanged.

## Why the config declares both top-level and Preview DO bindings
The Worker code reads these classes from `env.OKX_DEMO_LEDGER` and `env.OKX_DEMO_EXECUTION_LEDGER`. Cloudflare requires Preview binding declarations when code uses `env` bindings; the diagnostic Worker must not reuse the active Preview's namespace IDs.

## Current status
- The candidate is intentionally not externally reachable yet: `workers_dev=false` and `preview_urls=false`. A custom domain plus verified Cloudflare Access policy is a separate release prerequisite.
- The diagnostic-only runtime path is not yet separated from the full execution runtime. Do not set `OKX_DEMO_EXECUTION_ENABLED=true` merely to bypass the current 404 guard; a dedicated read-only handler is required before runtime deployment.
- The separate Worker name and both execution flags set to `false` are authored in the isolated branch.
- No diagnostic Worker has been deployed, no secrets have been copied or added, no active Worker version has been changed, and no OKX endpoint has been called by this setup work.
- The active `okx-ai-agent-preview` Worker remains separate and unchanged by these branch-only changes.

## CI validation (2026-12-04)
- Latest GitHub Actions run [47386272177](https://github.com/manhdungub-boop/ai-thuc-chien-blog/actions/runs/47386272177) completed successfully.
- Full diagnostic Worker bundle syntax check: passed.
- Wrangler `4.135.0` `deploy --dry-run` using the isolated config: passed; no deployment was made.
- Five Node.js tests passed: three account-client diagnostic tests and two Preview configuration safety tests.
- An earlier run failed on an unsupported Wrangler config field and a stale Worker-name assertion; both were corrected before the successful run.
