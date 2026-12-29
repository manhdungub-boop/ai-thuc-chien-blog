import test from "node:test";
import assert from "node:assert/strict";
import { callStateStore } from "../src/state-store-client.mjs";

const TOKEN = "internal-client-test-token-0123456789abcdef";
const LEASE_OWNER = "123e4567-e89b-12d3-a456-426614174000";

function mockNamespace(response = new Response("{}", { status: 200 })) {
  const calls = [];
  const namespace = {
    idFromName(name) {
      calls.push({ identity: name });
      return { id: "fixed:" + name };
    },
    get(id) {
      calls.push({ id });
      return {
        async fetch(request) {
          calls.push({
            url: request.url,
            method: request.method,
            headers: [...request.headers.entries()],
            body: request.method === "POST" ? await request.text() : null,
          });
          return response;
        },
      };
    },
  };
  return { namespace, calls };
}

test("State Store client uses a fixed object identity and only the dedicated internal credential", async () => {
  const { namespace, calls } = mockNamespace();
  const response = await callStateStore({
    AGENT_STATE_STORE: namespace,
    AGENT_STATE_STORE_TOKEN: TOKEN,
  }, "reserve", { task: { type: "seo.audit", idempotencyKey: "test-key-0123456789abcdef", payload: { path: "/guides" } } });

  assert.equal(response.status, 200);
  assert.deepEqual(calls[0], { identity: "agent-runtime-global" });
  assert.deepEqual(calls[1], { id: { id: "fixed:agent-runtime-global" } });
  const request = calls[2];
  assert.equal(request.url, "https://agent-state-store.internal/reserve");
  assert.equal(request.method, "POST");
  assert.deepEqual(request.headers.sort(), [
    ["authorization", "Bearer " + TOKEN],
    ["content-type", "application/json"],
  ]);
  assert.match(request.body, /"type":"seo.audit"/);
});

test("State Store client allows only fixed operations and rejects caller-controlled paths", async () => {
  const { namespace, calls } = mockNamespace();
  const env = { AGENT_STATE_STORE: namespace, AGENT_STATE_STORE_TOKEN: TOKEN };
  await assert.rejects(() => callStateStore(env, "../admin", {}), /operation_not_allowed/);
  await assert.rejects(() => callStateStore(env, "reserve", { url: "https://attacker.test" }), /state_store_request_invalid/);
  assert.equal(calls.length, 0);
});

test("State Store client fails closed without a binding or strong internal token", async () => {
  await assert.rejects(() => callStateStore({}, "usage", {}), /state_store_unavailable/);
  const { namespace, calls } = mockNamespace();
  await assert.rejects(() => callStateStore({ AGENT_STATE_STORE: namespace }, "usage", {}), /state_store_unavailable/);
  await assert.rejects(() => callStateStore({
    AGENT_STATE_STORE: namespace,
    AGENT_STATE_STORE_TOKEN: "short",
  }, "usage", {}), /state_store_unavailable/);
  assert.equal(calls.length, 0);
});

test("State Store client validates read queries and bounds POST bodies", async () => {
  const { namespace, calls } = mockNamespace();
  const env = { AGENT_STATE_STORE: namespace, AGENT_STATE_STORE_TOKEN: TOKEN };
  await assert.rejects(() => callStateStore(env, "task", { taskId: "x".repeat(65) }), /task_id_invalid/);
  await assert.rejects(() => callStateStore(env, "usage", { day: "not-a-date" }), /usage_day_invalid/);
  await assert.rejects(() => callStateStore(env, "usage", { day: "2026-02-31" }), /usage_day_invalid/);
  await assert.rejects(() => callStateStore(env, "reserve", { task: { type: "seo.audit", idempotencyKey: "invalid-key", payload: { path: "/guides" } } }), /state_store_task_invalid/);
  await assert.rejects(() => callStateStore(env, "transition", { taskId: "task-1", status: "queued" }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "transition", { taskId: "task-1", status: "failed", errorCode: "INVALID CODE" }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "transition", {
    taskId: "task-1",
    status: "failed",
    errorCode: "x".repeat(20_000),
  }), /state_store_request_invalid/);
  assert.equal(calls.length, 0);
});

test("State Store client builds constrained GET queries without forwarding arbitrary headers", async () => {
  const { namespace, calls } = mockNamespace();
  await callStateStore({
    AGENT_STATE_STORE: namespace,
    AGENT_STATE_STORE_TOKEN: TOKEN,
  }, "task", { taskId: "task_123" });
  const request = calls[2];
  assert.equal(request.method, "GET");
  assert.equal(request.url, "https://agent-state-store.internal/task?id=task_123");
  assert.deepEqual(request.headers, [["authorization", "Bearer " + TOKEN]]);
});

test("State Store client exposes only validated lease operations on fixed internal routes", async () => {
  const { namespace, calls } = mockNamespace();
  const env = { AGENT_STATE_STORE: namespace, AGENT_STATE_STORE_TOKEN: TOKEN };
  const cases = [
    ["claim", { taskId: "task_123" }, "/claim"],
    ["heartbeat", { taskId: "task_123", leaseOwner: LEASE_OWNER, leaseGeneration: 2 }, "/heartbeat"],
    ["complete", { taskId: "task_123", leaseOwner: LEASE_OWNER, leaseGeneration: 2, status: "succeeded", result: { taskType: "content.review", status: "pass", findingCount: 0, findings: [] } }, "/complete"],
    ["recover", { taskId: "task_123", actor: "operator-01", requestId: "request-1234567890123456" }, "/recover"],
  ];

  for (const [operation, input, path] of cases) {
    await callStateStore(env, operation, input);
    const request = calls.at(-1);
    assert.equal(request.url, "https://agent-state-store.internal" + path);
    assert.equal(request.method, "POST");
    assert.deepEqual(request.headers.sort(), [
      ["authorization", "Bearer " + TOKEN],
      ["content-type", "application/json"],
    ]);
    assert.deepEqual(JSON.parse(request.body), input);
  }
});

test("State Store client rejects malformed lease identities, generations, states, and extra fields", async () => {
  const { namespace, calls } = mockNamespace();
  const env = { AGENT_STATE_STORE: namespace, AGENT_STATE_STORE_TOKEN: TOKEN };
  await assert.rejects(() => callStateStore(env, "claim", { taskId: "../task" }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "recover", { taskId: "task_1" }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "recover", { taskId: "task_1", actor: "operator-01", requestId: "short" }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "recover", { taskId: "task_1", actor: "operator-01", requestId: "request-1234567890123456", extra: true }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "heartbeat", {
    taskId: "task_1", leaseOwner: "not-a-lease-owner", leaseGeneration: 1,
  }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "heartbeat", {
    taskId: "task_1", leaseOwner: LEASE_OWNER, leaseGeneration: 0,
  }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "complete", {
    taskId: "task_1", leaseOwner: LEASE_OWNER, leaseGeneration: 1, status: "queued",
  }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "complete", {
    taskId: "task_1", leaseOwner: LEASE_OWNER, leaseGeneration: 1, status: "succeeded", errorCode: "should-not-be-here",
  }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "complete", {
    taskId: "task_1", leaseOwner: LEASE_OWNER, leaseGeneration: 1, status: "failed", errorCode: "INVALID CODE",
  }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "complete", {
    taskId: "task_1", leaseOwner: LEASE_OWNER, leaseGeneration: 1, status: "failed", result: { status: "pass" },
  }), /state_store_request_invalid/);
  await assert.rejects(() => callStateStore(env, "complete", {
    taskId: "task_1", leaseOwner: LEASE_OWNER, leaseGeneration: 1, status: "cancelled", result: { status: "pass" },
  }), /state_store_request_invalid/);
  assert.equal(calls.length, 0);
});

test("State Store client bounds replay-consume calls and aborts a stalled Durable Object request", async () => {
  let observedSignal = null;
  const namespace = {
    idFromName(name) {
      assert.equal(name, "agent-runtime-global");
      return "agent-runtime-global";
    },
    get() {
      return {
        fetch(request) {
          observedSignal = request.signal;
          return new Promise(() => {});
        },
      };
    },
  };
  const env = { AGENT_STATE_STORE: namespace, AGENT_STATE_STORE_TOKEN: TOKEN };
  const startedAt = Date.now();
  await assert.rejects(() => callStateStore(env, "oidcReplayConsume", {
    jti: "timeout-test-jti-0001",
    expiresAt: "1800000300",
  }, { timeoutMs: 10 }), /state_store_unavailable/);
  assert.equal(observedSignal?.aborted, true);
  assert.ok(Date.now() - startedAt < 1000, "the replay call must not hang beyond its explicit timeout");
});

test("State Store client rejects invalid timeout options before contacting the Durable Object", async () => {
  const { namespace, calls } = mockNamespace();
  const env = { AGENT_STATE_STORE: namespace, AGENT_STATE_STORE_TOKEN: TOKEN };
  const input = { jti: "timeout-test-jti-0001", expiresAt: "1800000300" };
  await assert.rejects(() => callStateStore(env, "oidcReplayConsume", input, { timeoutMs: 0 }), /state_store_timeout_invalid/);
  await assert.rejects(() => callStateStore(env, "oidcReplayConsume", input, { timeoutMs: 20_000 }), /state_store_timeout_invalid/);
  await assert.rejects(() => callStateStore(env, "oidcReplayConsume", input, { timeoutMs: 100, extra: true }), /state_store_options_invalid/);
  assert.equal(calls.length, 0);
});
