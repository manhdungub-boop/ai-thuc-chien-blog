// The CI job also performs a no-deploy Wrangler config dry run.
import assert from "node:assert/strict";
import test from "node:test";
import { createOkxDemoWorkerAccountClient } from "./okx-demo-worker-account-client.diagnostic-candidate.mjs";

const signer = {
  mode: "demo",
  readOnly: true,
  async signGet() {
    return {
      "OK-ACCESS-KEY": "TEST-KEY-SENTINEL",
      "OK-ACCESS-SIGN": "TEST-SIGNATURE-SENTINEL",
      "OK-ACCESS-PASSPHRASE": "TEST-PASSPHRASE-SENTINEL",
      "x-simulated-trading": "1"
    };
  }
};

function client(fetchImpl) {
  return createOkxDemoWorkerAccountClient({
    mode: "demo",
    readOnly: true,
    signer,
    fetchImpl,
    timeoutMs: 1000
  });
}

test("balance success remains GET-only and passes the signer headers unchanged", async () => {
  let observed;
  const api = client(async (_url, init) => {
    observed = init;
    return new Response(JSON.stringify({
      code: "0",
      data: [{ details: [] }]
    }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  });
  const result = await api.getBalance();
  assert.equal(result.mode, "demo");
  assert.equal(result.readOnly, true);
  assert.equal(result.data.length, 1);
  assert.equal(observed.method, "GET");
  assert.equal(observed.redirect, "error");
  assert.equal(observed.headers["x-simulated-trading"], "1");
  assert.equal(observed.headers["OK-ACCESS-KEY"], "TEST-KEY-SENTINEL");
});

test("fetch TypeError diagnostics expose stage but never exception text or credentials", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  try {
    const api = client(async () => {
      throw new TypeError("PRIVATE-ERROR-MESSAGE-SENTINEL");
    });
    await assert.rejects(api.getBalance(), TypeError);
  } finally {
    console.error = original;
  }
  const output = lines.join("\n");
  assert.match(output, /"stage":"fetch"/);
  for (const secret of [
    "PRIVATE-ERROR-MESSAGE-SENTINEL",
    "TEST-KEY-SENTINEL",
    "TEST-SIGNATURE-SENTINEL",
    "TEST-PASSPHRASE-SENTINEL"
  ]) assert.equal(output.includes(secret), false);
});

test("response-body TypeError is attributed to body-read stage without logging body text", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  try {
    const api = client(async () => ({
      status: 200,
      ok: true,
      headers: { get(name) {
        if (name === "content-type") return "application/json";
        if (name === "content-length") return null;
        return null;
      } },
      async arrayBuffer() {
        throw new TypeError("PRIVATE-BODY-ERROR-SENTINEL");
      }
    }));
    await assert.rejects(api.getBalance(), TypeError);
  } finally {
    console.error = original;
  }
  const output = lines.join("\n");
  assert.equal(lines.length, 1, "one diagnostic event should be emitted per failed request");
  assert.match(output, /"stage":"response_body_read"/);
  assert.equal(output.includes('"stage":"response_received"'), false);
  assert.equal(output.includes("PRIVATE-BODY-ERROR-SENTINEL"), false);
});
