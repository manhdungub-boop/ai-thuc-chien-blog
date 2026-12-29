import { callStateStore } from "./state-store-client.mjs";
import { verifyGitHubActionsOidcTokenWithTrustedJwks } from "./github-oidc-trusted-verify.mjs";

const MAX_REPLAY_RESPONSE_BYTES = 1024;
const OIDC_REPLAY_STORE_TIMEOUT_MS = 5_000;

export async function readReplayResponse(response, deadlineAt) {
  if (!response || response.status !== 200 ||
      !response.headers?.get("content-type")?.match(/^application\/json(?:\s*;|\s*$)/i)) {
    return null;
  }

  const declared = response.headers.get("content-length");
  if (declared !== null &&
      (!/^(0|[1-9][0-9]*)$/.test(declared) || Number(declared) > MAX_REPLAY_RESPONSE_BYTES)) {
    return null;
  }
  if (!response.body || typeof response.body.getReader !== "function") return null;

  if (!Number.isSafeInteger(deadlineAt) || deadlineAt <= Date.now()) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  const cancelReader = () => {
    try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {}
  };
  try {
    while (true) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        cancelReader();
        return null;
      }
      let timeoutId;
      let timedOut = false;
      const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
          timedOut = true;
          cancelReader();
          resolve(null);
        }, remainingMs);
      });
      let readResult;
      try {
        readResult = await Promise.race([reader.read(), timeoutPromise]);
      } finally {
        clearTimeout(timeoutId);
      }
      if (timedOut || !readResult) return null;
      if (readResult.done) break;
      total += readResult.value.byteLength;
      if (total > MAX_REPLAY_RESPONSE_BYTES) {
        cancelReader();
        return null;
      }
      chunks.push(readResult.value);
    }
  } catch {
    return null;
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

/**
 * Verifies a GitHub Actions token against the pinned GitHub issuer and atomically
 * consumes its jti in the Durable Object State Store. Identity is returned only
 * after replay consumption succeeds. Callers must perform no state change before
 * this function returns ok:true.
 *
 * The Worker uses this primitive for the dedicated OIDC Pause endpoint and the
 * separately pinned one-shot, read-only Preview task endpoint. The one-shot
 * route can invoke only the State Store's provenance-checked start gate; this
 * primitive does not authorize general-purpose Resume, recovery, publishing,
 * or arbitrary task execution.
 */
export async function authorizeGitHubActionsOperator(token, {
  env = {},
  expected,
  nowSeconds = Math.floor(Date.now() / 1000),
  clockSkewSeconds = 30,
  fetchImpl = fetch,
  callStateStoreImpl = callStateStore,
} = {}) {
  const verified = await verifyGitHubActionsOidcTokenWithTrustedJwks(token, {
    expected,
    nowSeconds,
    clockSkewSeconds,
    fetchImpl,
  });
  if (!verified.ok) return verified;

  const replayDeadlineAt = Date.now() + OIDC_REPLAY_STORE_TIMEOUT_MS;
  let response;
  try {
    response = await callStateStoreImpl(env, "oidcReplayConsume", {
      jti: verified.identity.jti,
      expiresAt: String(verified.identity.expiresAt),
    }, { timeoutMs: OIDC_REPLAY_STORE_TIMEOUT_MS });
  } catch {
    return { ok: false, error: "oidc_replay_store_unavailable" };
  }

  if (response?.status === 409) return { ok: false, error: "oidc_token_replayed" };
  if (response?.status !== 200) return { ok: false, error: "oidc_replay_store_unavailable" };

  const replay = await readReplayResponse(response, replayDeadlineAt);
  if (!replay || replay.ok !== true || replay.consumed !== true ||
      Object.keys(replay).some((key) => !["ok", "consumed"].includes(key))) {
    return { ok: false, error: "oidc_replay_response_invalid" };
  }

  return { ok: true, identity: verified.identity, replayConsumed: true };
}
