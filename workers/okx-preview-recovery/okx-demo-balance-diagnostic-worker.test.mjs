import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createOkxBalanceDiagnosticWorker } from "./okx-demo-balance-diagnostic-worker.mjs";

const token = "diagnostic-bearer-token-sentinel-with-32-plus-chars";
const env = {
  OKX_DIAGNOSTIC_BEARER_TOKEN: token,
  OKX_DEMO_MODE: "demo",
  OKX_API_REGION: "global",
  OKX_DEMO_EXECUTION_ENABLED: "false",
  OKX_DEMO_ORDER_WRITES_ENABLED: "false",
  OKX_DEMO_API_KEY: "read-only-api-key-sentinel-with-enough-length-123456789",
  OKX_DEMO_SECRET_KEY: "read-only-secret-key-sentinel-with-enough-length-123456789",
  OKX_DEMO_PASSPHRASE: "demo-passphrase"
};

function request(method = "GET", path = "/api/diagnostics/okx/balance", authorization = "Bearer " + token) {
  return new Request("https://diagnostic.invalid" + path, {
    method,
    headers: authorization ? { authorization } : {}
  });
}

test("rejects unauthenticated requests without calling OKX", async () => {
  let called = false;
  const worker = createOkxBalanceDiagnosticWorker({ fetchImpl: async () => { called = true; } });
  const response = await worker.fetch(request("GET", undefined, ""), env);
  assert.equal(response.status, 401);
  assert.equal(called, false);
});

test("allows only fixed read-only balance GET and returns redacted metadata", async () => {
  let observed;
  const worker = createOkxBalanceDiagnosticWorker({
    cryptoProvider: webcrypto,
    clock: () => 1796428800000,
    fetchImpl: async (url, init) => {
      observed = { url, init };
      return new Response(JSON.stringify({
        code: "0",
        data: [{ details: [{ ccy: "USDT", eq: "98765.4321" }, { ccy: "BTC", eq: "0.5" }] }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  const response = await worker.fetch(request(), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.mode, "demo");
  assert.equal(body.readOnly, true);
  assert.equal(body.orderWritesEnabled, false);
  assert.deepEqual(body.assetCodes, ["BTC", "USDT"]);
  assert.equal(JSON.stringify(body).includes("98765.4321"), false);
  assert.equal(observed.url, "https://openapi.okx.com/api/v5/account/balance");
  assert.equal(observed.init.method, "GET");
  assert.equal(observed.init.redirect, "error");
  assert.equal(observed.init.headers["x-simulated-trading"], "1");
  assert.equal(observed.init.headers["OK-ACCESS-PASSPHRASE"], env.OKX_DEMO_PASSPHRASE);
});

test("rejects non-GET methods and unknown paths", async () => {
  let called = false;
  const worker = createOkxBalanceDiagnosticWorker({ fetchImpl: async () => { called = true; } });
  assert.equal((await worker.fetch(request("POST"), env)).status, 405);
  assert.equal((await worker.fetch(request("GET", "/api/diagnostics/okx/other"), env)).status, 404);
  assert.equal(called, false);
});

test("fails closed for an unknown API region without calling OKX", async () => {
  let called = false;
  const worker = createOkxBalanceDiagnosticWorker({ fetchImpl: async () => { called = true; } });
  const response = await worker.fetch(request(), { ...env, OKX_API_REGION: "unknown" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "OKX_API_REGION_REQUIRED" });
  assert.equal(called, false);
});

test("rejects inherited object property names as API regions", async () => {
  let called = false;
  const worker = createOkxBalanceDiagnosticWorker({ fetchImpl: async () => { called = true; } });
  for (const region of ["constructor", "toString", "__proto__"]) {
    const response = await worker.fetch(request(), { ...env, OKX_API_REGION: region });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "OKX_API_REGION_REQUIRED" });
  }
  assert.equal(called, false);
});

test("uses the allowlisted EEA host when explicitly configured", async () => {
  let observedUrl;
  const worker = createOkxBalanceDiagnosticWorker({
    cryptoProvider: webcrypto,
    clock: () => 1796428800000,
    fetchImpl: async (url) => {
      observedUrl = url;
      return new Response(JSON.stringify({ code: "0", data: [{ details: [] }] }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  const response = await worker.fetch(request(), { ...env, OKX_API_REGION: "eea" });
  assert.equal(response.status, 200);
  assert.equal(observedUrl, "https://eea.okx.com/api/v5/account/balance");
});


test("uses the allowlisted US/AU host when explicitly configured", async () => {
  let observedUrl;
  const worker = createOkxBalanceDiagnosticWorker({
    cryptoProvider: webcrypto,
    clock: () => 1796428800000,
    fetchImpl: async (url) => {
      observedUrl = url;
      return new Response(JSON.stringify({ code: "0", data: [{ details: [] }] }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  const response = await worker.fetch(request(), { ...env, OKX_API_REGION: "us-au" });
  assert.equal(response.status, 200);
  assert.equal(observedUrl, "https://us.okx.com/api/v5/account/balance");
});

test("refuses order writes when the order-write flag is not false", async () => {
  let called = false;
  const worker = createOkxBalanceDiagnosticWorker({ fetchImpl: async () => { called = true; } });
  const response = await worker.fetch(request(), { ...env, OKX_DEMO_ORDER_WRITES_ENABLED: "true" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "DIAGNOSTIC_FLAGS_INVALID" });
  assert.equal(called, false);
});

test("refuses any execution flag other than false", async () => {
  let called = false;
  const worker = createOkxBalanceDiagnosticWorker({ fetchImpl: async () => { called = true; } });
  assert.equal((await worker.fetch(request(), { ...env, OKX_DEMO_EXECUTION_ENABLED: "true" })).status, 503);
  assert.equal(called, false);
});

test("redacts response-body failures and emits exactly one stage event", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  try {
    const worker = createOkxBalanceDiagnosticWorker({
      cryptoProvider: webcrypto,
      clock: () => 1796428800000,
      fetchImpl: async () => ({
        status: 200,
        ok: true,
        headers: { get: (name) => name === "content-type" ? "application/json" : null },
        body: {
          getReader() {
            return {
              async read() { throw new TypeError("PRIVATE-ERROR-MESSAGE-SENTINEL"); },
              releaseLock() {}
            };
          }
        }
      })
    });
    const response = await worker.fetch(request(), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "OKX_READ_FAILED", stage: "response_body_read" });
  } finally {
    console.error = original;
  }
  assert.equal(lines.length, 1);
  assert.match(lines[0], /"stage":"response_body_read"/);
  assert.equal(lines[0].includes("PRIVATE-ERROR-MESSAGE-SENTINEL"), false);
  assert.equal(lines[0].includes(token), false);
  assert.equal(lines[0].includes(env.OKX_DEMO_SECRET_KEY), false);
});


test("stops reading an oversized OKX response before buffering the full body", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  let cancelled = false;
  try {
    const oversized = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(256 * 1024));
        controller.enqueue(new Uint8Array(1));
      },
      cancel() { cancelled = true; }
    });
    const worker = createOkxBalanceDiagnosticWorker({
      cryptoProvider: webcrypto,
      clock: () => 1796428800000,
      fetchImpl: async () => new Response(oversized, {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    });
    const response = await worker.fetch(request(), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "OKX_READ_FAILED", stage: "response_body_read" });
  } finally {
    console.error = original;
  }
  await Promise.resolve();
  assert.equal(cancelled, true);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /"stage":"response_body_read"/);
});


test("aborts an upstream request when the diagnostic timeout expires", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  let aborted = false;
  try {
    const worker = createOkxBalanceDiagnosticWorker({
      cryptoProvider: webcrypto,
      clock: () => 1796428800000,
      timeoutMs: 10,
      fetchImpl: async (_url, init) => new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("PRIVATE-TIMEOUT-DETAIL", "AbortError"));
        }, { once: true });
      })
    });
    const response = await worker.fetch(request(), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "OKX_READ_FAILED", stage: "fetch" });
  } finally {
    console.error = original;
  }
  assert.equal(aborted, true);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /"stage":"fetch"/);
  assert.equal(lines[0].includes("PRIVATE-TIMEOUT-DETAIL"), false);
});


test("rejects non-JSON upstream responses without exposing their body", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  try {
    const worker = createOkxBalanceDiagnosticWorker({
      cryptoProvider: webcrypto,
      clock: () => 1796428800000,
      fetchImpl: async () => new Response("PRIVATE-HTML-SENTINEL", {
        status: 200, headers: { "content-type": "text/html" }
      })
    });
    const response = await worker.fetch(request(), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      error: "OKX_READ_FAILED",
      stage: "content_type_validation"
    });
  } finally {
    console.error = original;
  }
  assert.equal(lines.length, 1);
  assert.equal(lines[0].includes("PRIVATE-HTML-SENTINEL"), false);
});

test("rejects an OKX error envelope even when HTTP status is successful", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  try {
    const worker = createOkxBalanceDiagnosticWorker({
      cryptoProvider: webcrypto,
      clock: () => 1796428800000,
      fetchImpl: async () => new Response(JSON.stringify({
        code: "50111",
        msg: "PRIVATE-API-ERROR-SENTINEL",
        data: []
      }), { status: 200, headers: { "content-type": "application/json" } })
    });
    const response = await worker.fetch(request(), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      error: "OKX_READ_FAILED",
      stage: "okx_envelope_validation"
    });
  } finally {
    console.error = original;
  }
  assert.equal(lines.length, 1);
  assert.equal(lines[0].includes("PRIVATE-API-ERROR-SENTINEL"), false);
});

test("rejects non-200 upstream status without reading a private response body", async () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  try {
    const worker = createOkxBalanceDiagnosticWorker({
      cryptoProvider: webcrypto,
      clock: () => 1796428800000,
      fetchImpl: async () => new Response("PRIVATE-HTTP-BODY-SENTINEL", {
        status: 429, headers: { "content-type": "application/json" }
      })
    });
    const response = await worker.fetch(request(), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      error: "OKX_READ_FAILED",
      stage: "response_metadata"
    });
  } finally {
    console.error = original;
  }
  assert.equal(lines.length, 1);
  assert.match(lines[0], /"status":429/);
  assert.equal(lines[0].includes("PRIVATE-HTTP-BODY-SENTINEL"), false);
});

test("rejects query parameters instead of allowing caller-controlled upstream input", async () => {
  let called = false;
  const worker = createOkxBalanceDiagnosticWorker({
    fetchImpl: async () => { called = true; }
  });
  const response = await worker.fetch(
    request("GET", "/api/diagnostics/okx/balance?ccy=BTC"),
    env
  );
  assert.equal(response.status, 404);
  assert.equal(called, false);
});


test("signs the exact fixed GET path with the documented HMAC-SHA256 prehash", async () => {
  let observed;
  const fixedNow = 1796428800000;
  const worker = createOkxBalanceDiagnosticWorker({
    cryptoProvider: webcrypto,
    clock: () => fixedNow,
    fetchImpl: async (_url, init) => {
      observed = init;
      return new Response(JSON.stringify({ code: "0", data: [{ details: [] }] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
  });
  const response = await worker.fetch(request(), env);
  assert.equal(response.status, 200);
  const timestamp = new Date(fixedNow).toISOString();
  const key = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.OKX_DEMO_SECRET_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expectedBytes = new Uint8Array(await webcrypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "GET" + "/api/v5/account/balance")
  ));
  let binary = "";
  for (const byte of expectedBytes) binary += String.fromCharCode(byte);
  assert.equal(observed.headers["OK-ACCESS-TIMESTAMP"], timestamp);
  assert.equal(observed.headers["OK-ACCESS-SIGN"], btoa(binary));
  assert.equal(observed.headers["OK-ACCESS-KEY"], env.OKX_DEMO_API_KEY);
  assert.equal(observed.headers["OK-ACCESS-PASSPHRASE"], env.OKX_DEMO_PASSPHRASE);
  assert.equal(observed.headers["x-simulated-trading"], "1");
});
