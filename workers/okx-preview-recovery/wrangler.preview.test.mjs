import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("./wrangler.preview.jsonc", import.meta.url), "utf8"));

test("diagnostic Preview uses a standalone read-only Worker with all write flags disabled", () => {
  assert.equal(config.name, "okx-ai-agent-preview-diagnostic-20261204");
  assert.equal(config.main, "./okx-demo-balance-diagnostic-worker.mjs");
  assert.notEqual(config.name, "okx-ai-agent-preview");
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(config.vars.OKX_DEMO_MODE, "demo");
  assert.equal(config.vars.OKX_DEMO_EXECUTION_ENABLED, "false");
  assert.equal(config.vars.OKX_DEMO_ORDER_WRITES_ENABLED, "false");
  assert.equal(config.previews.vars.OKX_DEMO_MODE, "demo");
  assert.equal(config.previews.vars.OKX_DEMO_EXECUTION_ENABLED, "false");
  assert.equal(config.previews.vars.OKX_DEMO_ORDER_WRITES_ENABLED, "false");
});

test("diagnostic Preview has no Durable Objects, migrations, routes, or embedded secrets", () => {
  assert.equal(config.durable_objects, undefined);
  assert.equal(config.migrations, undefined);
  assert.equal(config.routes, undefined);
  const serialized = JSON.stringify(config);
  assert.doesNotMatch(serialized, /namespace_id|secret_text|OKX_DIAGNOSTIC_BEARER_TOKEN|OKX_DEMO_API_KEY|OKX_DEMO_SECRET_KEY|OKX_DEMO_PASSPHRASE/);
});
