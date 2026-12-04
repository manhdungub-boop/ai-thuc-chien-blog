import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("./wrangler.preview.jsonc", import.meta.url), "utf8"));

test("Preview configuration stays demo-only with order writes disabled", () => {
  assert.equal(config.name, "okx-ai-agent-preview-diagnostic-20261204");
  assert.notEqual(config.name, "okx-ai-agent-preview");
  assert.equal(config.vars.OKX_DEMO_MODE, "demo");
  assert.equal(config.vars.OKX_DEMO_EXECUTION_ENABLED, "false");
  assert.equal(config.vars.OKX_DEMO_ORDER_WRITES_ENABLED, "false");
  assert.equal(config.previews.vars.OKX_DEMO_MODE, "demo");
  assert.equal(config.previews.vars.OKX_DEMO_EXECUTION_ENABLED, "false");
  assert.equal(config.previews.vars.OKX_DEMO_ORDER_WRITES_ENABLED, "false");
});

test("Preview uses its own SQLite Durable Object classes, not active namespace IDs", () => {
  const expected = new Map([
    ["OKX_DEMO_LEDGER", "OkxDemoSnapshotLedger"],
    ["OKX_DEMO_EXECUTION_LEDGER", "OkxDemoExecutionLedger"]
  ]);
  for (const [binding, className] of expected) {
    assert.ok(config.durable_objects.bindings.some(x => x.name === binding && x.class_name === className));
    assert.ok(config.previews.durable_objects.bindings.some(x => x.name === binding && x.class_name === className));
    assert.ok(config.migrations.some(x => x.new_sqlite_classes?.includes(className)));
  }
  const serialized = JSON.stringify(config);
  assert.doesNotMatch(serialized, /namespace_id|secret_text|OKX_DEMO_API_KEY|OKX_DEMO_SECRET_KEY|OKX_DEMO_PASSPHRASE/);
});
