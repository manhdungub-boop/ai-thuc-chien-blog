# Isolated OKX diagnostic Preview

This configuration is for a Cloudflare Worker Preview on the existing `okx-ai-agent-preview` Worker. It is not a production deployment and does not create a second Worker.

## Isolation and safety
- Uses the recovered Worker bundle with stage-only balance diagnostics.
- Keeps `OKX_DEMO_EXECUTION_ENABLED=false` and `OKX_DEMO_ORDER_WRITES_ENABLED=false` in the Preview configuration.
- Uses a separate execution scope identifier.
- Declares SQLite Durable Object classes for `OKX_DEMO_LEDGER` and `OKX_DEMO_EXECUTION_LEDGER`; Cloudflare Worker Previews provision isolated Durable Object namespaces/storage per Preview.
- Does not bind the existing Preview namespace IDs.
- Does not include OAuth client secrets, OKX credentials, Access tokens, CSRF tokens, or any other secret values.
- Does not configure cron triggers or production routes.

## Required before an actual Preview deploy
1. Confirm Wrangler 4.135.0 or later and run a dry-run build using this config.
2. Deploy with `wrangler preview --config workers/okx-preview-recovery/wrangler.preview.jsonc` from this branch, after the owner has authorized the Cloudflare API token for the runner. The token must be stored as a GitHub Actions secret and must have least-privilege Workers Scripts edit access; never commit it.
3. Configure Cloudflare Access for the Preview hostname before sending any authenticated requests. Preview URLs are public by default.
4. Set Preview-only credentials as secrets only if needed for GET-only account diagnostics. Do not copy production credentials into source or plain-text vars. Do not enable order writes.
5. Verify the Preview's DO bindings point to Preview-specific namespaces and confirm active Worker deployments/settings remain unchanged.

## Why the config declares both top-level and Preview DO bindings
The Worker code reads these classes from `env.OKX_DEMO_LEDGER` and `env.OKX_DEMO_EXECUTION_LEDGER`. Cloudflare requires the Preview binding declarations when code uses `env` bindings; Preview Durable Object namespaces are provisioned separately from production and other Previews.

## Current status
Configuration authored only. No Preview was deployed, no secret was added, no active Worker version was changed, and no OKX endpoint was called by this setup work.


## CI validation (2026-12-04)
- GitHub Actions run `47354357544` completed successfully.
- Full Worker bundle syntax check: passed.
- Wrangler `4.135.0` `deploy --dry-run` with this Preview config: passed; no deployment was made.
- Five Node.js tests passed: three balance-client diagnostic tests and two Preview configuration safety tests.
