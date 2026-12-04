const API_BASES = Object.freeze({
  global: "https://openapi.okx.com",
  "us-au": "https://us.okx.com",
  eea: "https://eea.okx.com"
});
const BALANCE_PATH = "/api/v5/account/balance";
const ROUTE_PATH = "/api/diagnostics/okx/balance";
const MAX_RESPONSE_BYTES = 256 * 1024;
const TIMEOUT_MS = 5000;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    }
  });
}

function validSecret(value) {
  return typeof value === "string" && value.trim().length >= 32;
}

function validCredential(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}

function sameSecret(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

function safeErrorType(error) {
  return typeof error?.name === "string"
    ? error.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 32) || "Error"
    : "Error";
}

function diagnosticLog(stage, error, status) {
  console.error("OKX_BALANCE_DIAGNOSTIC", JSON.stringify({
    stage,
    ...(Number.isInteger(status) ? { status } : {}),
    errorType: safeErrorType(error)
  }));
}

async function signBalanceGet(env, cryptoProvider, clock) {
  const now = clock();
  if (!Number.isSafeInteger(now) || now <= 0) throw new Error("INVALID_CLOCK");
  const timestamp = new Date(now).toISOString();
  const key = await cryptoProvider.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.OKX_DEMO_SECRET_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await cryptoProvider.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "GET" + BALANCE_PATH)
  );
  let binary = "";
  for (const byte of new Uint8Array(signature)) binary += String.fromCharCode(byte);
  return {
    "OK-ACCESS-KEY": env.OKX_DEMO_API_KEY,
    "OK-ACCESS-SIGN": btoa(binary),
    "OK-ACCESS-TIMESTAMP": timestamp,
    "OK-ACCESS-PASSPHRASE": env.OKX_DEMO_PASSPHRASE,
    "x-simulated-trading": "1",
    accept: "application/json"
  };
}

export function createOkxBalanceDiagnosticWorker({
  fetchImpl = globalThis.fetch,
  cryptoProvider = globalThis.crypto,
  clock = () => Date.now(),
  timeoutMs = TIMEOUT_MS
} = {}) {
  return {
    async fetch(request, env) {
      if (!(request instanceof Request)) return json(400, { error: "REQUEST_REQUIRED" });
      const url = new URL(request.url);
      if (url.pathname !== ROUTE_PATH || url.search) return json(404, { error: "NOT_FOUND" });
      if (request.method !== "GET") {
        return new Response(JSON.stringify({ error: "METHOD_NOT_ALLOWED" }), {
          status: 405,
          headers: { allow: "GET", "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
        });
      }

      const expectedToken = env?.OKX_DIAGNOSTIC_BEARER_TOKEN;
      const suppliedToken = request.headers.get("authorization") || "";
      const expectedAuthorization = validSecret(expectedToken) ? "Bearer " + expectedToken : "";
      if (!expectedAuthorization || !sameSecret(suppliedToken, expectedAuthorization)) {
        return json(401, { error: "AUTHENTICATION_REQUIRED" });
      }

      if (
        env?.OKX_DEMO_MODE !== "demo" ||
        env?.OKX_DEMO_EXECUTION_ENABLED !== "false" ||
        env?.OKX_DEMO_ORDER_WRITES_ENABLED !== "false"
      ) {
        return json(503, { error: "DIAGNOSTIC_FLAGS_INVALID" });
      }
      const region = env?.OKX_API_REGION;
      const apiBase = Object.hasOwn(API_BASES, region) ? API_BASES[region] : undefined;
      if (!apiBase) return json(503, { error: "OKX_API_REGION_REQUIRED" });

      if (
        !validCredential(env.OKX_DEMO_API_KEY) ||
        !validCredential(env.OKX_DEMO_SECRET_KEY) ||
        !validCredential(env.OKX_DEMO_PASSPHRASE) ||
        typeof fetchImpl !== "function" ||
        !cryptoProvider?.subtle
      ) {
        return json(503, { error: "READ_ONLY_DIAGNOSTIC_CONFIGURATION_REQUIRED" });
      }

      let stage = "request_signing";
      let timer;
      const controller = new AbortController();
      try {
        const headers = await signBalanceGet(env, cryptoProvider, clock);
        stage = "fetch";
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error("OKX_REQUEST_TIMEOUT"));
          }, timeoutMs);
        });
        const operation = (async () => {
          const response = await fetchImpl(apiBase + BALANCE_PATH, {
            method: "GET",
            headers,
            redirect: "error",
            signal: controller.signal
          });
          stage = "response_metadata";
          if (!response || response.status !== 200 || response.ok !== true) {
            const error = new Error("OKX_HTTP_ERROR");
            error.status = Number.isInteger(response?.status) ? response.status : undefined;
            throw error;
          }
          const contentType = response.headers?.get?.("content-type") || "";
          stage = "content_type_validation";
          if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType)) {
            throw new Error("OKX_CONTENT_TYPE_INVALID");
          }
          stage = "response_body_read";
          const reader = response.body?.getReader();
          if (!reader) throw new Error("OKX_RESPONSE_BODY_MISSING");
          const chunks = [];
          let totalBytes = 0;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              totalBytes += value.byteLength;
              if (totalBytes > MAX_RESPONSE_BYTES) {
                await reader.cancel().catch(() => {});
                throw new Error("OKX_RESPONSE_TOO_LARGE");
              }
              chunks.push(value);
            }
          } finally {
            reader.releaseLock();
          }
          const bytes = new Uint8Array(totalBytes);
          let offset = 0;
          for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
          }
          stage = "json_parse";
          let body;
          try {
            body = JSON.parse(new TextDecoder().decode(bytes));
          } catch {
            throw new Error("OKX_JSON_INVALID");
          }
          stage = "okx_envelope_validation";
          if (!body || body.code !== "0" || !Array.isArray(body.data) || body.data.length !== 1) {
            throw new Error("OKX_API_ENVELOPE_INVALID");
          }
          const details = body.data[0]?.details;
          if (!Array.isArray(details)) throw new Error("OKX_BALANCE_DETAILS_INVALID");
          const currencies = [...new Set(details
            .map((item) => item && typeof item.ccy === "string" ? item.ccy : null)
            .filter((value) => value && /^[A-Z0-9]{2,12}$/.test(value)))].sort();
          return json(200, {
            ok: true,
            mode: "demo",
            readOnly: true,
            orderWritesEnabled: false,
            endpoint: BALANCE_PATH,
            accountRows: 1,
            assetCount: currencies.length,
            assetCodes: currencies
          });
        })();
        return await Promise.race([operation, timeout]);
      } catch (error) {
        diagnosticLog(stage, error, error?.status);
        return json(502, { error: "OKX_READ_FAILED", stage });
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

export default {
  async fetch(request, env) {
    return createOkxBalanceDiagnosticWorker().fetch(request, env);
  }
};
