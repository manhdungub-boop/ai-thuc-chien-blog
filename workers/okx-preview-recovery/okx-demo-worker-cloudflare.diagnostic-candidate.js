var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/okx-demo-worker-cloudflare.js
import { DurableObject } from "cloudflare:workers";

// src/okx-demo-webcrypto-signer.js
var DEMO_HEADER = "1";
var ALLOWED_GET_PATHS = /* @__PURE__ */ new Set([
  "/api/v5/account/balance",
  "/api/v5/account/account-position-risk?instType=SWAP",
  "/api/v5/account/config",
  "/api/v5/account/positions?instType=SWAP&instId=BTC-USDT-SWAP,ETH-USDT-SWAP",
  "/api/v5/account/positions-history?instType=SWAP&instId=BTC-USDT-SWAP&limit=100",
  "/api/v5/account/positions-history?instType=SWAP&instId=ETH-USDT-SWAP&limit=100"
]);
function fail(code) {
  throw new Error(code);
}
__name(fail, "fail");
function allowedGetPath(value) {
  if (ALLOWED_GET_PATHS.has(value)) return true;
  if (typeof value !== "string") return false;
  const orderPrefix = "/api/v5/trade/order?instId=";
  const algoPrefix = "/api/v5/trade/order-algo?algoClOrdId=";
  const leveragePrefix = "/api/v5/account/leverage-info?instId=";
  return value.startsWith(orderPrefix) && /^(?:BTC-USDT-SWAP|ETH-USDT-SWAP)&clOrdId=[A-Za-z0-9]{1,32}$/.test(value.slice(orderPrefix.length)) || value.startsWith(algoPrefix) && /^[A-Za-z0-9]{1,32}$/.test(value.slice(algoPrefix.length)) || value.startsWith(leveragePrefix) && /^(?:BTC-USDT-SWAP|ETH-USDT-SWAP)&mgnMode=isolated$/.test(value.slice(leveragePrefix.length)) || allowedHistoryPath(value, "/api/v5/trade/fills-history", { instType: "SWAP" }) && (new URLSearchParams(value.slice(value.indexOf("?") + 1)).get("instId") === "BTC-USDT-SWAP" || new URLSearchParams(value.slice(value.indexOf("?") + 1)).get("instId") === "ETH-USDT-SWAP") || allowedHistoryPath(value, "/api/v5/account/bills-archive", { instType: "SWAP", ccy: "USDT", mgnMode: "isolated", ctType: "linear", type: "8" }) && (new URLSearchParams(value.slice(value.indexOf("?") + 1)).get("instId") === "BTC-USDT-SWAP" || new URLSearchParams(value.slice(value.indexOf("?") + 1)).get("instId") === "ETH-USDT-SWAP");
}
__name(allowedGetPath, "allowedGetPath");
function validSecret(value) {
  return typeof value === "string" && value.trim().length > 0;
}
__name(validSecret, "validSecret");
function allowedHistoryPath(value, path, fixedKeys) {
  if (typeof value !== "string") return false;
  const q = value.indexOf("?");
  if (q < 0 || value.slice(0, q) !== path) return false;
  const query = value.slice(q + 1), params = new URLSearchParams(query);
  if (!query || params.toString() !== query) return false;
  const entries = [...params.entries()], seen = /* @__PURE__ */ new Set();
  for (const [key] of entries) {
    if (seen.has(key)) return false;
    seen.add(key);
  }
  const allowed = /* @__PURE__ */ new Set([...Object.keys(fixedKeys), "instId", "limit", "after"]);
  if (entries.some(([key]) => !allowed.has(key))) return false;
  for (const [key, expected] of Object.entries(fixedKeys)) if (params.get(key) !== expected) return false;
  const limit = params.get("limit");
  if (!limit || !/^(?:[1-9]|[1-9][0-9]|100)$/.test(limit)) return false;
  const after = params.get("after");
  return after === null || /^\d{1,24}$/.test(after);
}
__name(allowedHistoryPath, "allowedHistoryPath");
function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
__name(toBase64, "toBase64");
function createOkxDemoWebCryptoSigner({
  mode,
  readOnly,
  apiKey,
  secretKey,
  passphrase,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  if (mode !== "demo") fail("DEMO_MODE_REQUIRED");
  if (readOnly !== true) fail("READ_ONLY_MODE_REQUIRED");
  if (!validSecret(apiKey) || !validSecret(secretKey) || !validSecret(passphrase)) {
    fail("OKX_DEMO_CREDENTIALS_REQUIRED");
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.importKey !== "function" || typeof cryptoProvider.subtle.sign !== "function" || typeof clock !== "function" || typeof btoa !== "function") {
    fail("WEB_CRYPTO_UNAVAILABLE");
  }
  async function signGet(requestPath) {
    if (typeof requestPath !== "string" || !allowedGetPath(requestPath)) {
      fail("OKX_DEMO_GET_PATH_NOT_ALLOWED");
    }
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) fail("INVALID_CLOCK");
    const timestamp2 = new Date(now).toISOString();
    const prehash = timestamp2 + "GET" + requestPath;
    const key = await cryptoProvider.subtle.importKey(
      "raw",
      new TextEncoder().encode(secretKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signature = await cryptoProvider.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(prehash)
    );
    return Object.freeze({
      "OK-ACCESS-KEY": apiKey,
      "OK-ACCESS-SIGN": toBase64(new Uint8Array(signature)),
      "OK-ACCESS-TIMESTAMP": timestamp2,
      "OK-ACCESS-PASSPHRASE": passphrase,
      "x-simulated-trading": DEMO_HEADER,
      accept: "application/json"
    });
  }
  __name(signGet, "signGet");
  return Object.freeze({ signGet, mode: "demo", readOnly: true });
}
__name(createOkxDemoWebCryptoSigner, "createOkxDemoWebCryptoSigner");

// src/okx-demo-worker-account-client.js
var API_BASE = "https://openapi.okx.com";
var MAX_RESPONSE_BYTES = 256 * 1024;
var ENDPOINTS = Object.freeze({
  balance: "/api/v5/account/balance",
  accountPositionRisk: "/api/v5/account/account-position-risk?instType=SWAP",
  accountConfig: "/api/v5/account/config",
  positions: "/api/v5/account/positions?instType=SWAP&instId=BTC-USDT-SWAP,ETH-USDT-SWAP"
});
var ALLOWED_INSTRUMENTS = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
var CLIENT_ID = /^[A-Za-z0-9]{1,32}$/;
function fail2(code) {
  throw new Error(code);
}
__name(fail2, "fail");
function logOkxReadDiagnostic(stage, details = {}) {
  const errorName = typeof details.error?.name === "string"
    ? details.error.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 32)
    : undefined;
  const payload = { stage, ...(details.path ? { path: details.path.split("?")[0] } : {}),
    ...(Number.isInteger(details.status) ? { status: details.status } : {}),
    ...(typeof details.contentType === "string" ? { contentType: details.contentType.split(";")[0].slice(0, 80) } : {}),
    ...(Number.isSafeInteger(details.contentLength) ? { contentLength: details.contentLength } : {}),
    ...(errorName ? { errorType: errorName } : {}) };
  console.error("OKX_DEMO_READ_DIAGNOSTIC", JSON.stringify(payload));
}
__name(logOkxReadDiagnostic, "logOkxReadDiagnostic");
async function readJsonResponse(response) {
  let stage = "response_metadata";
  try {
  if (!response || response.status !== 200 || response.ok !== true) {
    fail2("OKX_DEMO_HTTP_ERROR");
  }
  const contentType = response.headers?.get?.("content-type") ?? "";
  stage = "content_type_validation";
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType)) {
    fail2("OKX_DEMO_CONTENT_TYPE_INVALID");
  }
  const contentLength = response.headers?.get?.("content-length");
  stage = "content_length_validation";
  if (contentLength !== null && contentLength !== void 0) {
    const length = Number(contentLength);
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_RESPONSE_BYTES) {
      fail2("OKX_DEMO_RESPONSE_TOO_LARGE");
    }
  }
  stage = "response_body_read";
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_RESPONSE_BYTES) fail2("OKX_DEMO_RESPONSE_TOO_LARGE");
  let body;
  stage = "json_parse";
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail2("OKX_DEMO_JSON_INVALID");
  }
  stage = "okx_envelope_validation";
  if (!body || body.code !== "0" || !Array.isArray(body.data)) {
    fail2("OKX_DEMO_API_ERROR");
  }
  return body.data;
  } catch (error) {
    logOkxReadDiagnostic(stage, { error });
    throw error;
  }
}
__name(readJsonResponse, "readJsonResponse");
function createOkxDemoWorkerAccountClient({
  mode,
  readOnly,
  signer,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5e3
} = {}) {
  if (mode !== "demo") fail2("DEMO_MODE_REQUIRED");
  if (readOnly !== true) fail2("READ_ONLY_MODE_REQUIRED");
  if (!signer || signer.mode !== "demo" || signer.readOnly !== true || typeof signer.signGet !== "function" || typeof fetchImpl !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 3e4) {
    fail2("INVALID_OKX_DEMO_WORKER_CLIENT_CONFIGURATION");
  }
  async function get(path) {
    let stage = "request_signing";
    const controller = new AbortController();
    let timer;
    try {
      const headers = await signer.signGet(path);
      stage = "fetch";
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("OKX_DEMO_REQUEST_TIMEOUT"));
        }, timeoutMs);
      });
      const operation = (async () => {
        const response = await fetchImpl(API_BASE + path, {
          method: "GET",
          headers,
          redirect: "error",
          signal: controller.signal
        });
        stage = "response_received";
        return await readJsonResponse(response);
      })();
      return await Promise.race([operation, timeout]);
    } catch (error) {
      logOkxReadDiagnostic(stage, { path, error });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  __name(get, "get");
  const tagged = /* @__PURE__ */ __name((data) => Object.freeze({
    source: "OKX_DEMO_PRIVATE_REST",
    mode: "demo",
    readOnly: true,
    data
  }), "tagged");
  async function getPositions() {
    const data = await get(ENDPOINTS.positions);
    if (data.some((row) => !row || row.instType !== "SWAP" || !ALLOWED_INSTRUMENTS.has(row.instId))) {
      fail2("OKX_DEMO_POSITIONS_INVALID");
    }
    return tagged(data);
  }
  __name(getPositions, "getPositions");
  function validateHistoryQuery({ instId, after, limit }) {
    if (!ALLOWED_INSTRUMENTS.has(instId)) fail2("INSTRUMENT_NOT_ALLOWED");
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail2("INVALID_HISTORY_LIMIT");
    if (after !== void 0 && (typeof after !== "string" || !/^\d{1,24}$/.test(after))) fail2("INVALID_HISTORY_CURSOR");
  }
  __name(validateHistoryQuery, "validateHistoryQuery");
  async function getFillsHistory({ instId, after, limit = 100 } = {}) {
    validateHistoryQuery({ instId, after, limit });
    const params = new URLSearchParams({ instType: "SWAP", instId, limit: String(limit) });
    if (after !== void 0) params.set("after", after);
    const data = await get("/api/v5/trade/fills-history?" + params);
    for (const row of data) {
      if (!row || row.instType !== "SWAP" || row.instId !== instId || typeof row.billId !== "string" || !/^\d{1,24}$/.test(row.billId) || typeof row.tradeId !== "string" || !row.tradeId || typeof row.fillTime !== "string" || !/^\d{13}$/.test(row.fillTime) || typeof row.fillPnl !== "string" || !row.fillPnl.trim() || !Number.isFinite(Number(row.fillPnl)) || typeof row.fee !== "string" || !row.fee.trim() || !Number.isFinite(Number(row.fee)) || row.feeCcy !== "USDT" || !["net", "long", "short"].includes(row.posSide) || typeof row.subType !== "string" || !/^\d+$/.test(row.subType)) fail2("OKX_DEMO_FILL_HISTORY_INVALID");
    }
    return tagged(data);
  }
  __name(getFillsHistory, "getFillsHistory");
  async function getFundingBillsHistory({ instId, after, limit = 100 } = {}) {
    validateHistoryQuery({ instId, after, limit });
    const params = new URLSearchParams({ instType: "SWAP", instId, ccy: "USDT", mgnMode: "isolated", ctType: "linear", type: "8", limit: String(limit) });
    if (after !== void 0) params.set("after", after);
    const data = await get("/api/v5/account/bills-archive?" + params);
    for (const row of data) {
      if (!row || row.instType !== "SWAP" || row.instId !== instId || typeof row.billId !== "string" || !/^\d{1,24}$/.test(row.billId) || row.type !== "8" || typeof row.subType !== "string" || !/^\d+$/.test(row.subType)) fail2("OKX_DEMO_FUNDING_HISTORY_INVALID");
      if (!["173", "174"].includes(row.subType)) continue;
      if (row.ccy !== "USDT" || row.mgnMode !== "isolated" || typeof row.ts !== "string" || !/^\d{13}$/.test(row.ts) || typeof row.balChg !== "string" || !row.balChg.trim() || !Number.isFinite(Number(row.balChg)) || typeof row.pnl !== "string" || !row.pnl.trim() || !Number.isFinite(Number(row.pnl))) fail2("OKX_DEMO_FUNDING_HISTORY_INVALID");
      const delta = Number(row.balChg);
      if (row.subType === "173" && delta > 0 || row.subType === "174" && delta < 0) fail2("OKX_DEMO_FUNDING_SIGN_MISMATCH");
    }
    return tagged(data);
  }
  __name(getFundingBillsHistory, "getFundingBillsHistory");
  async function getPositionsHistory(instId) {
    if (!ALLOWED_INSTRUMENTS.has(instId)) fail2("INSTRUMENT_NOT_ALLOWED");
    const data = await get("/api/v5/account/positions-history?instType=SWAP&instId=" + instId + "&limit=100");
    if (data.some((row) => !row || row.instId !== instId || !["net", "long", "short"].includes(row.posSide) || row.mgnMode !== "isolated" || typeof row.pos !== "string" || !/^-?(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/.test(row.pos) || !/^\d{13}$/.test(String(row.cTime)) || !/^\d{13}$/.test(String(row.uTime)))) {
      fail2("OKX_DEMO_POSITION_HISTORY_INVALID");
    }
    return tagged(data);
  }
  __name(getPositionsHistory, "getPositionsHistory");
  async function getAccountConfig() {
    const data = await get(ENDPOINTS.accountConfig);
    if (data.length !== 1 || !data[0] || typeof data[0].acctLv !== "string" || typeof data[0].posMode !== "string") fail2("OKX_DEMO_ACCOUNT_CONFIG_INVALID");
    return tagged(data);
  }
  __name(getAccountConfig, "getAccountConfig");
  async function getLeverageInfo(instId) {
    if (!ALLOWED_INSTRUMENTS.has(instId)) fail2("INSTRUMENT_NOT_ALLOWED");
    const data = await get("/api/v5/account/leverage-info?instId=" + instId + "&mgnMode=isolated");
    if (!data.length || data.some((row) => !row || row.instId !== instId || row.mgnMode !== "isolated" || !["long", "short", "net"].includes(row.posSide) || typeof row.lever !== "string" || !/^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/.test(row.lever))) {
      fail2("OKX_DEMO_LEVERAGE_INFO_INVALID");
    }
    return tagged(data);
  }
  __name(getLeverageInfo, "getLeverageInfo");
  async function getOrderByClientId(instId, clOrdId) {
    if (!ALLOWED_INSTRUMENTS.has(instId) || typeof clOrdId !== "string" || !CLIENT_ID.test(clOrdId)) {
      fail2("INVALID_ORDER_LOOKUP");
    }
    const data = await get("/api/v5/trade/order?instId=" + instId + "&clOrdId=" + clOrdId);
    if (data.length > 1 || data.some((row) => !row || row.instId !== instId || row.clOrdId !== clOrdId || typeof row.state !== "string" || typeof row.accFillSz !== "string" || typeof row.sz !== "string" || typeof row.ordId !== "string")) {
      fail2("OKX_DEMO_ORDER_LOOKUP_INVALID");
    }
    return tagged(data);
  }
  __name(getOrderByClientId, "getOrderByClientId");
  async function getAlgoOrderByClientId(algoClOrdId) {
    if (typeof algoClOrdId !== "string" || !CLIENT_ID.test(algoClOrdId)) fail2("INVALID_ALGO_LOOKUP");
    const data = await get("/api/v5/trade/order-algo?algoClOrdId=" + algoClOrdId);
    if (data.length > 1 || data.some((row) => !row || row.algoClOrdId !== algoClOrdId || typeof row.state !== "string" || typeof row.instId !== "string")) {
      fail2("OKX_DEMO_ALGO_LOOKUP_INVALID");
    }
    return tagged(data);
  }
  __name(getAlgoOrderByClientId, "getAlgoOrderByClientId");
  return Object.freeze({
    mode: "demo",
    readOnly: true,
    async getBalance() {
      const data = await get(ENDPOINTS.balance);
      if (data.length !== 1 || !data[0] || !Array.isArray(data[0].details)) {
        fail2("OKX_DEMO_BALANCE_INVALID");
      }
      return tagged(data);
    },
    async getAccountPositionRisk() {
      const data = await get(ENDPOINTS.accountPositionRisk);
      if (data.length !== 1 || !data[0] || !Array.isArray(data[0].balData) || !Array.isArray(data[0].posData) || typeof data[0].ts !== "string" || !/^\d+$/.test(data[0].ts)) {
        fail2("OKX_DEMO_ACCOUNT_POSITION_RISK_INVALID");
      }
      return tagged(data);
    },
    getPositions,
    getPositionsHistory,
    getFillsHistory,
    getFundingBillsHistory,
    getAccountConfig,
    getLeverageInfo,
    getOrderByClientId,
    getAlgoOrderByClientId
  });
}
__name(createOkxDemoWorkerAccountClient, "createOkxDemoWorkerAccountClient");
// src/okx-demo-equity-snapshot.js
var SOURCE = "OKX_DEMO_PRIVATE_REST";
function fail3(code) {
  throw new Error(code);
}
__name(fail3, "fail");
async function syncOkxDemoEquitySnapshot({
  mode,
  accountClient,
  ledger,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  maxExchangeSnapshotAgeMs = 3e4
} = {}) {
  if (mode !== "demo") fail3("DEMO_MODE_REQUIRED");
  if (!accountClient || typeof accountClient.getAccountPositionRisk !== "function" || !ledger || typeof ledger.appendEquitySnapshot !== "function") {
    fail3("EQUITY_SNAPSHOT_DEPENDENCIES_REQUIRED");
  }
  if (typeof clock !== "function" || !Number.isSafeInteger(maxExchangeSnapshotAgeMs) || maxExchangeSnapshotAgeMs < 1) {
    fail3("INVALID_EQUITY_SNAPSHOT_CONFIGURATION");
  }
  const requestedAt = clock();
  if (!Number.isSafeInteger(requestedAt) || requestedAt <= 0) fail3("INVALID_EQUITY_SNAPSHOT_CLOCK");
  const response = await accountClient.getAccountPositionRisk();
  const observedAt = clock();
  if (!Number.isSafeInteger(observedAt) || observedAt < requestedAt) fail3("INVALID_EQUITY_SNAPSHOT_CLOCK");
  if (!response || response.source !== SOURCE || response.mode !== "demo" || response.readOnly !== true || !Array.isArray(response.data) || response.data.length !== 1) fail3("UNTRUSTED_EQUITY_SNAPSHOT");
  const snapshot = response.data[0];
  if (!snapshot || typeof snapshot.ts !== "string" || !/^\d{13}$/.test(snapshot.ts) || !Array.isArray(snapshot.balData) || !Array.isArray(snapshot.posData)) {
    fail3("OKX_DEMO_ACCOUNT_POSITION_RISK_INVALID");
  }
  const accountSnapshotTimestamp = Number(snapshot.ts);
  if (!Number.isSafeInteger(accountSnapshotTimestamp) || accountSnapshotTimestamp <= 0 || accountSnapshotTimestamp > observedAt) fail3("EQUITY_SNAPSHOT_TIMESTAMP_INVALID");
  if (observedAt - accountSnapshotTimestamp > maxExchangeSnapshotAgeMs) fail3("EQUITY_SNAPSHOT_EXCHANGE_DATA_STALE");
  const rows3 = snapshot.balData.filter((row) => row && row.ccy === "USDT");
  if (rows3.length !== 1 || typeof rows3[0].eq !== "string" || !rows3[0].eq.trim()) {
    fail3("USDT_EQUITY_MISSING_OR_AMBIGUOUS");
  }
  const equityUsdt = Number(rows3[0].eq);
  if (!Number.isFinite(equityUsdt) || equityUsdt <= 0) fail3("USDT_EQUITY_INVALID");
  const baselineSourceRef = String(accountSnapshotTimestamp);
  const observationSourceRef = String(accountSnapshotTimestamp) + ":" + String(observedAt);
  const baselineMethods = typeof ledger.getInitialEquityBaseline === "function" && typeof ledger.recordInitialEquityBaseline === "function";
  if (typeof ledger.getInitialEquityBaseline === "function" !== (typeof ledger.recordInitialEquityBaseline === "function")) {
    fail3("EQUITY_BASELINE_LEDGER_INCOMPLETE");
  }
  if (baselineMethods && !await ledger.getInitialEquityBaseline()) {
    await ledger.recordInitialEquityBaseline({
      baselineId: `okx_demo_equity_baseline:${accountSnapshotTimestamp}`,
      occurredAt: accountSnapshotTimestamp,
      equityUsdt,
      source: "OKX_DEMO_PRIVATE_REST",
      sourceRef: baselineSourceRef
    });
  }
  return ledger.appendEquitySnapshot({
    eventId: "okx_demo_equity:" + observationSourceRef,
    occurredAt: observedAt,
    equityUsdt,
    source: "okx_demo_account_position_risk",
    sourceRef: observationSourceRef,
    details: Object.freeze({
      currency: "USDT",
      accountSnapshotTimestamp,
      observedAt,
      accountingField: "balData.USDT.eq",
      totalEqIgnored: true
    })
  });
}
__name(syncOkxDemoEquitySnapshot, "syncOkxDemoEquitySnapshot");

// src/okx-demo-cash-balance-snapshot.js
function fail4(code) {
  throw new Error(code);
}
__name(fail4, "fail");
async function syncOkxDemoCashBalanceSnapshot({
  mode,
  accountClient,
  ledger,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  if (mode !== "demo") fail4("DEMO_MODE_REQUIRED");
  if (!accountClient || typeof accountClient.getBalance !== "function" || !ledger || typeof ledger.appendCashBalanceSnapshot !== "function") {
    fail4("CASH_BALANCE_SNAPSHOT_DEPENDENCIES_REQUIRED");
  }
  if (typeof clock !== "function") {
    fail4("INVALID_CASH_BALANCE_SNAPSHOT_CONFIGURATION");
  }
  const requestedAt = clock();
  if (!Number.isSafeInteger(requestedAt) || requestedAt <= 0) fail4("INVALID_CASH_BALANCE_SNAPSHOT_CLOCK");
  const response = await accountClient.getBalance();
  const observedAt = clock();
  if (!Number.isSafeInteger(observedAt) || observedAt < requestedAt) fail4("INVALID_CASH_BALANCE_SNAPSHOT_CLOCK");
  if (!response || response.source !== "OKX_DEMO_PRIVATE_REST" || response.mode !== "demo" || response.readOnly !== true || !Array.isArray(response.data) || response.data.length !== 1 || !Array.isArray(response.data[0]?.details)) fail4("UNTRUSTED_CASH_BALANCE_SNAPSHOT");
  const rows3 = response.data[0].details.filter((row2) => row2 && row2.ccy === "USDT");
  if (rows3.length !== 1) fail4("USDT_CASH_BALANCE_MISSING_OR_AMBIGUOUS");
  const row = rows3[0];
  if (typeof row.uTime !== "string" || !/^\d{13}$/.test(row.uTime)) {
    fail4("USDT_CASH_BALANCE_TIMESTAMP_INVALID");
  }
  const accountSnapshotTimestamp = Number(row.uTime);
  if (!Number.isSafeInteger(accountSnapshotTimestamp) || accountSnapshotTimestamp <= 0 || accountSnapshotTimestamp > observedAt) fail4("CASH_BALANCE_SNAPSHOT_TIMESTAMP_INVALID");
  if (typeof row.cashBal !== "string" || !row.cashBal.trim()) fail4("USDT_CASH_BALANCE_INVALID");
  const cashBalanceUsdt = Number(row.cashBal);
  if (!Number.isFinite(cashBalanceUsdt) || cashBalanceUsdt < 0) fail4("USDT_CASH_BALANCE_INVALID");
  return ledger.appendCashBalanceSnapshot({
    snapshotId: `okx_demo_cash_balance:${observedAt}`,
    occurredAt: observedAt,
    cashBalanceUsdt,
    source: "OKX_DEMO_PRIVATE_REST",
    sourceRef: String(accountSnapshotTimestamp),
    details: Object.freeze({
      currency: "USDT",
      accountingField: "details.USDT.cashBal",
      accountSnapshotTimestamp,
      observedAt,
      equityNotSubstituted: true
    })
  });
}
__name(syncOkxDemoCashBalanceSnapshot, "syncOkxDemoCashBalanceSnapshot");

// src/okx-demo-snapshot-sync.js
async function syncOkxDemoReadOnlySnapshots({
  mode,
  accountClient,
  ledger,
  equityLedger = ledger,
  cashBalanceLedger = ledger,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  if (mode !== "demo") throw new Error("DEMO_MODE_REQUIRED");
  if (!equityLedger || !cashBalanceLedger) throw new Error("SNAPSHOT_LEDGER_REQUIRED");
  const [equity, cashBalance] = await Promise.allSettled([
    syncOkxDemoEquitySnapshot({ mode, accountClient, ledger: equityLedger, clock }),
    syncOkxDemoCashBalanceSnapshot({ mode, accountClient, ledger: cashBalanceLedger, clock })
  ]);
  const summarize = /* @__PURE__ */ __name((result) => result.status === "fulfilled" ? Object.freeze({ status: result.value?.duplicate ? "DUPLICATE" : "CAPTURED", result: result.value }) : Object.freeze({ status: "ATTENTION_REQUIRED", errorCode: String(result.reason?.message ?? "SNAPSHOT_CAPTURE_FAILED").slice(0, 96) }), "summarize");
  return Object.freeze({
    mode: "demo",
    readOnly: true,
    mutatesLedger: true,
    orderExecution: false,
    riskEngineEligible: false,
    equity: summarize(equity),
    cashBalance: summarize(cashBalance),
    capturedAt: clock()
  });
}
__name(syncOkxDemoReadOnlySnapshots, "syncOkxDemoReadOnlySnapshots");

// src/google-reviewer-authenticator.js
var MAX_TOKEN_CHARS = 16384;
var MAX_JWKS_BYTES = 65536;
var GOOGLE_OIDC_ISSUER = "https://accounts.google.com";
var GOOGLE_OIDC_JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";
function fail5(code) {
  throw new Error(code);
}
__name(fail5, "fail");
function decodeBase64Url(segment) {
  if (typeof segment !== "string" || !/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try {
    const base64 = segment.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - segment.length % 4) % 4);
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    if (!bytes.length) return null;
    return bytes;
  } catch {
    return null;
  }
}
__name(decodeBase64Url, "decodeBase64Url");
function parseObject(bytes) {
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
__name(parseObject, "parseObject");
function validJwk(jwk, kid) {
  return jwk && typeof jwk === "object" && jwk.kid === kid && jwk.kty === "RSA" && (!jwk.use || jwk.use === "sig") && (!jwk.alg || jwk.alg === "RS256") && (!jwk.key_ops || Array.isArray(jwk.key_ops) && jwk.key_ops.includes("verify")) && !jwk.d && !jwk.p && !jwk.q && !jwk.dp && !jwk.dq && !jwk.qi && !jwk.oth && typeof jwk.n === "string" && typeof jwk.e === "string";
}
__name(validJwk, "validJwk");
function createGoogleReviewerAuthenticator({
  clientId,
  allowedSubjects,
  fetchImpl = globalThis.fetch,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  jwksCacheTtlMs = 3e5,
  clockToleranceSeconds = 60
} = {}) {
  const subjectSet = Array.isArray(allowedSubjects) && allowedSubjects.length >= 1 && allowedSubjects.length <= 100 && allowedSubjects.every((value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value)) && new Set(allowedSubjects).size === allowedSubjects.length ? new Set(allowedSubjects) : null;
  if (typeof clientId !== "string" || clientId.trim() !== clientId || clientId.length < 10 || clientId.length > 512 || !subjectSet || typeof fetchImpl !== "function" || !cryptoProvider?.subtle || typeof cryptoProvider.subtle.importKey !== "function" || typeof cryptoProvider.subtle.verify !== "function" || typeof clock !== "function" || !Number.isSafeInteger(jwksCacheTtlMs) || jwksCacheTtlMs < 1e3 || jwksCacheTtlMs > 36e5 || !Number.isInteger(clockToleranceSeconds) || clockToleranceSeconds < 0 || clockToleranceSeconds > 300) {
    fail5("GOOGLE_REVIEWER_CONFIGURATION_INVALID");
  }
  let cachedJwks = null;
  let cachedUntil = 0;
  async function getJwks(now) {
    if (cachedJwks && now < cachedUntil) return cachedJwks;
    const response = await fetchImpl(GOOGLE_OIDC_JWKS_URI, {
      method: "GET",
      redirect: "error",
      headers: { accept: "application/json" }
    });
    if (!response || response.status !== 200 || response.ok !== true) fail5("GOOGLE_JWKS_UNAVAILABLE");
    const contentType = response.headers?.get?.("content-type") ?? "";
    if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType)) fail5("GOOGLE_JWKS_CONTENT_TYPE_INVALID");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.byteLength > MAX_JWKS_BYTES) fail5("GOOGLE_JWKS_SIZE_INVALID");
    const parsed = parseObject(bytes);
    if (!parsed || !Array.isArray(parsed.keys) || !parsed.keys.length) fail5("GOOGLE_JWKS_INVALID");
    cachedJwks = parsed;
    cachedUntil = now + jwksCacheTtlMs;
    return cachedJwks;
  }
  __name(getJwks, "getJwks");
  return /* @__PURE__ */ __name(async function authenticateGoogleReviewer(request, { expectedNonce } = {}) {
    if (expectedNonce !== void 0 && (typeof expectedNonce !== "string" || !/^[A-Za-z0-9._~-]{16,256}$/.test(expectedNonce))) return null;
    const authorization = request?.headers?.get?.("Authorization");
    if (typeof authorization !== "string" || authorization.length > MAX_TOKEN_CHARS + 7) return null;
    const match = authorization.match(/^Bearer ([A-Za-z0-9_.-]+)$/);
    if (!match || match[1].length > MAX_TOKEN_CHARS) return null;
    const parts = match[1].split(".");
    if (parts.length !== 3) return null;
    const [encodedHeader, encodedClaims, encodedSignature] = parts;
    const headerBytes = decodeBase64Url(encodedHeader);
    const claimsBytes = decodeBase64Url(encodedClaims);
    const signature = decodeBase64Url(encodedSignature);
    if (!headerBytes || !claimsBytes || !signature) return null;
    const header = parseObject(headerBytes);
    const claims = parseObject(claimsBytes);
    if (!header || !claims || header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid || header.typ !== void 0 && header.typ !== "JWT" || Object.keys(header).some((key) => !["alg", "kid", "typ"].includes(key))) return null;
    const nowMs = clock();
    if (!Number.isFinite(nowMs) || nowMs <= 0) fail5("INVALID_GOOGLE_OIDC_CLOCK");
    const now = Math.floor(nowMs / 1e3);
    const jwks = await getJwks(nowMs);
    const matching = jwks.keys.filter((key) => key?.kid === header.kid);
    if (matching.length !== 1 || !validJwk(matching[0], header.kid)) return null;
    let publicKey;
    try {
      publicKey = await cryptoProvider.subtle.importKey(
        "jwk",
        matching[0],
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"]
      );
    } catch {
      return null;
    }
    let valid = false;
    try {
      valid = await cryptoProvider.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        publicKey,
        signature,
        new TextEncoder().encode(encodedHeader + "." + encodedClaims)
      );
    } catch {
      return null;
    }
    if (!valid) return null;
    const aud = claims.aud;
    const audienceMatches = typeof aud === "string" ? aud === clientId : Array.isArray(aud) && aud.every((value) => typeof value === "string") && aud.includes(clientId);
    const authorizedPartyMatches = claims.azp === void 0 ? !Array.isArray(aud) : claims.azp === clientId;
    const tolerance = clockToleranceSeconds;
    if (claims.iss !== GOOGLE_OIDC_ISSUER || !audienceMatches || !authorizedPartyMatches || typeof claims.sub !== "string" || !subjectSet.has(claims.sub) || !Number.isFinite(claims.exp) || claims.exp <= now - tolerance || !Number.isFinite(claims.iat) || claims.iat > now + tolerance || claims.exp <= claims.iat || claims.nbf !== void 0 && (!Number.isFinite(claims.nbf) || claims.nbf > now + tolerance) || expectedNonce !== void 0 && claims.nonce !== expectedNonce) return null;
    return Object.freeze({ subject: claims.sub, roles: Object.freeze(["reviewer"]) });
  }, "authenticateGoogleReviewer");
}
__name(createGoogleReviewerAuthenticator, "createGoogleReviewerAuthenticator");

// src/okx-demo-swap-order-payload.js
var ALLOWED = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
var DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
var CLIENT_ID2 = /^[A-Za-z0-9]{1,32}$/;
function fail6(code) {
  throw new Error(code);
}
__name(fail6, "fail");
function decimalParts(value, code) {
  if (typeof value !== "string" || !DECIMAL.test(value)) fail6(code);
  const [whole, fraction = ""] = value.split(".");
  if (whole.length > 24 || fraction.length > 18) fail6(code);
  return { whole: BigInt(whole), fraction, scale: fraction.length };
}
__name(decimalParts, "decimalParts");
function scaled(value, scale, code) {
  const parsed = decimalParts(value, code);
  if (parsed.scale > scale) fail6(code);
  return parsed.whole * 10n ** BigInt(scale) + BigInt(parsed.fraction.padEnd(scale, "0") || "0");
}
__name(scaled, "scaled");
function positiveDecimal(value, code) {
  const parsed = decimalParts(value, code);
  if (parsed.whole === 0n && !/[1-9]/.test(parsed.fraction)) fail6(code);
  return parsed;
}
__name(positiveDecimal, "positiveDecimal");
function isMultiple(value, step, code) {
  const v = positiveDecimal(value, code);
  const s = positiveDecimal(step, code);
  const scale = Math.max(v.scale, s.scale);
  return scaled(value, scale, code) % scaled(step, scale, code) === 0n;
}
__name(isMultiple, "isMultiple");
function compareDecimal(a, b, code) {
  const pa = positiveDecimal(a, code);
  const pb = positiveDecimal(b, code);
  const scale = Math.max(pa.scale, pb.scale);
  const av = scaled(a, scale, code);
  const bv = scaled(b, scale, code);
  return av < bv ? -1 : av > bv ? 1 : 0;
}
__name(compareDecimal, "compareDecimal");
function productWithinLimit(values, limit, code) {
  const parts = values.map((value) => decimalParts(value, code));
  const product = parts.reduce((total, part) => total * (part.whole * 10n ** BigInt(part.scale) + BigInt(part.fraction.padEnd(part.scale, "0") || "0")), 1n);
  const productScale = parts.reduce((total, part) => total + part.scale, 0);
  const cap = decimalParts(limit, code);
  const capValue = cap.whole * 10n ** BigInt(cap.scale) + BigInt(cap.fraction.padEnd(cap.scale, "0") || "0");
  return product * 10n ** BigInt(cap.scale) <= capValue * 10n ** BigInt(productScale);
}
__name(productWithinLimit, "productWithinLimit");
function freezeDeep(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freezeDeep(item);
    Object.freeze(value);
  }
  return value;
}
__name(freezeDeep, "freezeDeep");
function prepareOkxDemoSwapLimitOrder({
  mode,
  positionMode,
  proposal,
  instrument,
  maxNotionalUsdt = 25
} = {}) {
  if (mode !== "demo") fail6("DEMO_MODE_REQUIRED");
  if (!["net_mode", "long_short_mode"].includes(positionMode)) fail6("POSITION_MODE_UNSUPPORTED");
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal)) fail6("PROPOSAL_REQUIRED");
  if (!instrument || typeof instrument !== "object") fail6("INSTRUMENT_METADATA_REQUIRED");
  const {
    instrumentId,
    direction,
    contracts,
    entryPrice,
    markPrice,
    stopLossPrice,
    takeProfitPrice,
    clientOrderId,
    attachAlgoClientOrderId,
    marginMode = "isolated",
    orderType = "limit"
  } = proposal;
  if (!ALLOWED.has(instrumentId) || instrument.instrumentId !== instrumentId || instrument.instType !== "SWAP" || instrument.ctType !== "linear" || instrument.ctValCcy !== instrumentId.split("-")[0] || instrument.settleCcy !== "USDT") fail6("INSTRUMENT_NOT_ALLOWED_OR_UNTRUSTED");
  if (!["long", "short"].includes(direction)) fail6("DIRECTION_INVALID");
  if (marginMode !== "isolated") fail6("MARGIN_MODE_NOT_ALLOWED");
  if (orderType !== "limit") fail6("ORDER_TYPE_NOT_ALLOWED");
  if (typeof clientOrderId !== "string" || !CLIENT_ID2.test(clientOrderId) || typeof attachAlgoClientOrderId !== "string" || !CLIENT_ID2.test(attachAlgoClientOrderId) || attachAlgoClientOrderId === clientOrderId) fail6("CLIENT_ORDER_ID_INVALID");
  for (const [value, code] of [
    [contracts, "CONTRACT_SIZE_INVALID"],
    [entryPrice, "ENTRY_PRICE_INVALID"],
    [markPrice, "MARK_PRICE_INVALID"],
    [stopLossPrice, "STOP_LOSS_INVALID"],
    [takeProfitPrice, "TAKE_PROFIT_INVALID"],
    [instrument.ctVal, "CONTRACT_VALUE_INVALID"],
    [instrument.lotSz, "LOT_SIZE_INVALID"],
    [instrument.minSz, "MIN_SIZE_INVALID"],
    [instrument.tickSz, "TICK_SIZE_INVALID"]
  ]) positiveDecimal(value, code);
  if (compareDecimal(contracts, instrument.minSz, "CONTRACT_SIZE_INVALID") < 0) {
    fail6("BELOW_MINIMUM_CONTRACT_SIZE");
  }
  if (!isMultiple(contracts, instrument.lotSz, "CONTRACT_SIZE_INVALID")) fail6("CONTRACT_SIZE_STEP_INVALID");
  if (!isMultiple(entryPrice, instrument.tickSz, "ENTRY_PRICE_INVALID") || !isMultiple(stopLossPrice, instrument.tickSz, "STOP_LOSS_INVALID") || !isMultiple(takeProfitPrice, instrument.tickSz, "TAKE_PROFIT_INVALID")) fail6("PRICE_TICK_INVALID");
  if (direction === "long") {
    if (!(compareDecimal(stopLossPrice, entryPrice, "STOP_LOSS_INVALID") < 0 && compareDecimal(takeProfitPrice, entryPrice, "TAKE_PROFIT_INVALID") > 0)) {
      fail6("LONG_PROTECTIVE_PRICE_ORDER_INVALID");
    }
  } else if (!(compareDecimal(stopLossPrice, entryPrice, "STOP_LOSS_INVALID") > 0 && compareDecimal(takeProfitPrice, entryPrice, "TAKE_PROFIT_INVALID") < 0)) {
    fail6("SHORT_PROTECTIVE_PRICE_ORDER_INVALID");
  }
  const exposurePrice = compareDecimal(markPrice, entryPrice, "MARK_PRICE_INVALID") > 0 ? markPrice : entryPrice;
  const maxNotional = typeof maxNotionalUsdt === "number" && Number.isFinite(maxNotionalUsdt) ? String(maxNotionalUsdt) : maxNotionalUsdt;
  if (typeof maxNotional !== "string" || !productWithinLimit([contracts, instrument.ctVal, exposurePrice], maxNotional, "NOTIONAL_LIMIT_INVALID")) {
    fail6("NOTIONAL_LIMIT_EXCEEDED");
  }
  const notional = Number(contracts) * Number(instrument.ctVal) * Number(exposurePrice);
  if (!Number.isFinite(notional) || notional <= 0) fail6("NOTIONAL_LIMIT_EXCEEDED");
  const body = {
    instId: instrumentId,
    tdMode: "isolated",
    clOrdId: clientOrderId,
    side: direction === "long" ? "buy" : "sell",
    ordType: "limit",
    px: entryPrice,
    sz: contracts,
    attachAlgoOrds: [{
      attachAlgoClOrdId: attachAlgoClientOrderId,
      tpTriggerPx: takeProfitPrice,
      tpTriggerPxType: "mark",
      tpOrdPx: "-1",
      slTriggerPx: stopLossPrice,
      slTriggerPxType: "mark",
      slOrdPx: "-1"
    }]
  };
  if (positionMode === "long_short_mode") body.posSide = direction;
  return freezeDeep({
    body,
    checks: {
      mode: "demo",
      orderType: "limit",
      marginMode: "isolated",
      notionalUsdt: notional,
      notionalPriceSource: exposurePrice === markPrice ? "MARK_OR_GREATER" : "LIMIT_PRICE_OR_GREATER",
      maxNotionalUsdt,
      protectionActivation: "AFTER_PARENT_ORDER_FILLED",
      submissionAuthorized: false
    }
  });
}
__name(prepareOkxDemoSwapLimitOrder, "prepareOkxDemoSwapLimitOrder");

// src/okx-demo-order-signer.js
var DEMO_HEADER2 = "1";
var ORDER_PATH = "/api/v5/trade/order";
var ID = /^[A-Za-z0-9]{1,32}$/;
var DECIMAL2 = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
var ROOT_KEYS = /* @__PURE__ */ new Set([
  "instId",
  "tdMode",
  "clOrdId",
  "side",
  "ordType",
  "px",
  "sz",
  "attachAlgoOrds",
  "posSide"
]);
var ALLOWED_INSTRUMENTS2 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
function fail7(code) {
  throw new Error(code);
}
__name(fail7, "fail");
function nonempty(value) {
  return typeof value === "string" && value.trim().length > 0;
}
__name(nonempty, "nonempty");
function decimalString(value) {
  if (typeof value === "string") return DECIMAL2.test(value) && /[1-9]/.test(value) ? value : null;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const raw = String(value);
  if (!/[eE]/.test(raw)) return DECIMAL2.test(raw) && /[1-9]/.test(raw) ? raw : null;
  const [mantissa, exponentText] = raw.toLowerCase().split("e");
  const exponent = Number(exponentText);
  if (!Number.isSafeInteger(exponent)) return null;
  const [whole, fraction = ""] = mantissa.split(".");
  const digits = whole + fraction;
  const decimalIndex = whole.length + exponent;
  const expanded = decimalIndex <= 0 ? "0." + "0".repeat(-decimalIndex) + digits : decimalIndex >= digits.length ? digits + "0".repeat(decimalIndex - digits.length) : digits.slice(0, decimalIndex) + "." + digits.slice(decimalIndex);
  return DECIMAL2.test(expanded) && /[1-9]/.test(expanded) ? expanded : null;
}
__name(decimalString, "decimalString");
function validateOrderBody(rawBody) {
  if (typeof rawBody !== "string" || rawBody.length < 2 || rawBody.length > 8192) {
    fail7("OKX_DEMO_ORDER_BODY_INVALID");
  }
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    fail7("OKX_DEMO_ORDER_BODY_INVALID");
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || JSON.stringify(body) !== rawBody || Object.keys(body).some((key) => !ROOT_KEYS.has(key))) {
    fail7("OKX_DEMO_ORDER_BODY_NOT_CANONICAL");
  }
  if (!ALLOWED_INSTRUMENTS2.has(body.instId) || body.tdMode !== "isolated" || typeof body.clOrdId !== "string" || !ID.test(body.clOrdId) || !["buy", "sell"].includes(body.side) || body.ordType !== "limit" || typeof body.px !== "string" || !DECIMAL2.test(body.px) || !/[1-9]/.test(body.px) || typeof body.sz !== "string" || !DECIMAL2.test(body.sz) || !/[1-9]/.test(body.sz) || !/[1-9]/.test(body.sz)) fail7("OKX_DEMO_ORDER_BODY_NOT_ALLOWED");
  if (body.posSide !== void 0 && !(body.posSide === "long" && body.side === "buy" || body.posSide === "short" && body.side === "sell")) {
    fail7("OKX_DEMO_POSITION_SIDE_INVALID");
  }
  if (!Array.isArray(body.attachAlgoOrds) || body.attachAlgoOrds.length !== 1) {
    fail7("OKX_DEMO_PROTECTION_REQUIRED");
  }
  const algo = body.attachAlgoOrds[0];
  const algoKeys = /* @__PURE__ */ new Set([
    "attachAlgoClOrdId",
    "tpTriggerPx",
    "tpTriggerPxType",
    "tpOrdPx",
    "slTriggerPx",
    "slTriggerPxType",
    "slOrdPx"
  ]);
  if (!algo || typeof algo !== "object" || Array.isArray(algo) || Object.keys(algo).length !== algoKeys.size || Object.keys(algo).some((key) => !algoKeys.has(key)) || typeof algo.attachAlgoClOrdId !== "string" || !ID.test(algo.attachAlgoClOrdId) || algo.attachAlgoClOrdId === body.clOrdId || typeof algo.tpTriggerPx !== "string" || !DECIMAL2.test(algo.tpTriggerPx) || !/[1-9]/.test(algo.tpTriggerPx) || typeof algo.slTriggerPx !== "string" || !DECIMAL2.test(algo.slTriggerPx) || !/[1-9]/.test(algo.slTriggerPx) || algo.tpTriggerPxType !== "mark" || algo.slTriggerPxType !== "mark" || algo.tpOrdPx !== "-1" || algo.slOrdPx !== "-1") {
    fail7("OKX_DEMO_PROTECTION_INVALID");
  }
  return body;
}
__name(validateOrderBody, "validateOrderBody");
function toBase642(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
__name(toBase642, "toBase64");
function createOkxDemoOrderSigner({
  mode,
  writeEnabled,
  apiKey,
  secretKey,
  passphrase,
  signingAuthority,
  trustedPolicy,
  trustedMarketSnapshotProvider,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  if (mode !== "demo") fail7("DEMO_MODE_REQUIRED");
  if (!signingAuthority || typeof signingAuthority !== "object") fail7("SIGNING_AUTHORITY_REQUIRED");
  if (!trustedPolicy || !trustedPolicy.instrument || typeof trustedPolicy.instrument !== "object" || !["net_mode", "long_short_mode"].includes(trustedPolicy.positionMode) || !(typeof trustedPolicy.maxNotionalUsdt === "string" || typeof trustedPolicy.maxNotionalUsdt === "number") || !Number.isSafeInteger(trustedPolicy.maxMarketDataAgeMs) || trustedPolicy.maxMarketDataAgeMs < 1 || trustedPolicy.maxMarketDataAgeMs > 6e4 || typeof trustedMarketSnapshotProvider !== "function") {
    fail7("TRUSTED_SIGNER_POLICY_REQUIRED");
  }
  const trustedInstrument = Object.freeze(structuredClone(trustedPolicy.instrument));
  const trustedPositionMode = trustedPolicy.positionMode;
  const trustedMaxNotionalUsdt = trustedPolicy.maxNotionalUsdt;
  const trustedMaxMarketDataAgeMs = trustedPolicy.maxMarketDataAgeMs;
  if (writeEnabled !== true) fail7("DEMO_ORDER_WRITES_DISABLED");
  if (!nonempty(apiKey) || !nonempty(secretKey) || !nonempty(passphrase)) {
    fail7("OKX_DEMO_CREDENTIALS_REQUIRED");
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.importKey !== "function" || typeof cryptoProvider.subtle.sign !== "function" || typeof clock !== "function" || typeof btoa !== "function") {
    fail7("WEB_CRYPTO_UNAVAILABLE");
  }
  async function signOrder({ method, path, body, proposal, authority } = {}) {
    if (authority !== signingAuthority) fail7("SIGNING_AUTHORITY_REQUIRED");
    if (method !== "POST" || path !== ORDER_PATH) fail7("OKX_DEMO_WRITE_PATH_NOT_ALLOWED");
    validateOrderBody(body);
    if (!proposal || typeof proposal !== "object") {
      fail7("OKX_DEMO_BUILDER_CONTEXT_REQUIRED");
    }
    if (proposal.instrumentId !== trustedInstrument.instrumentId) {
      fail7("TRUSTED_INSTRUMENT_MISMATCH");
    }
    const key = await cryptoProvider.subtle.importKey(
      "raw",
      new TextEncoder().encode(secretKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const marketSnapshot = await trustedMarketSnapshotProvider(trustedInstrument.instrumentId);
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) fail7("INVALID_CLOCK");
    if (!marketSnapshot || marketSnapshot.source !== "OKX_PUBLIC_REST" || marketSnapshot.authenticated !== false || marketSnapshot.instrumentId !== trustedInstrument.instrumentId || !decimalString(marketSnapshot.markPrice) || !Number.isSafeInteger(marketSnapshot.marketDataTimestamp) || marketSnapshot.marketDataTimestamp > now || now - marketSnapshot.marketDataTimestamp > trustedMaxMarketDataAgeMs) {
      fail7("FRESH_PUBLIC_MARKET_SNAPSHOT_REQUIRED");
    }
    const trustedProposal = {
      ...proposal,
      markPrice: decimalString(marketSnapshot.markPrice),
      marketDataTimestamp: marketSnapshot.marketDataTimestamp
    };
    const rebuilt = prepareOkxDemoSwapLimitOrder({
      mode: "demo",
      positionMode: trustedPositionMode,
      proposal: trustedProposal,
      instrument: trustedInstrument,
      maxNotionalUsdt: trustedMaxNotionalUsdt
    });
    if (JSON.stringify(rebuilt.body) !== body) fail7("OKX_DEMO_ORDER_BUILDER_MISMATCH");
    const timestamp2 = new Date(now).toISOString();
    const prehash = timestamp2 + "POST" + ORDER_PATH + body;
    const signature = await cryptoProvider.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(prehash)
    );
    return Object.freeze({
      method: "POST",
      path: ORDER_PATH,
      body,
      headers: Object.freeze({
        "OK-ACCESS-KEY": apiKey,
        "OK-ACCESS-SIGN": toBase642(new Uint8Array(signature)),
        "OK-ACCESS-TIMESTAMP": timestamp2,
        "OK-ACCESS-PASSPHRASE": passphrase,
        "x-simulated-trading": DEMO_HEADER2,
        "content-type": "application/json",
        accept: "application/json"
      }),
      mode: "demo",
      writeEnabled: true
    });
  }
  __name(signOrder, "signOrder");
  return Object.freeze({ mode: "demo", writeEnabled: true, signOrder });
}
__name(createOkxDemoOrderSigner, "createOkxDemoOrderSigner");

// src/okx-public-swap-client.js
var API_BASE2 = "https://www.okx.com";
var MAX_RESPONSE_BYTES2 = 256 * 1024;
var ALLOWED_INSTRUMENTS3 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
function fail8(code) {
  throw new Error(code);
}
__name(fail8, "fail");
function numeric(value, code = "OKX_RESPONSE_INVALID") {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) fail8(code);
  return n;
}
__name(numeric, "numeric");
async function requestJson(fetchImpl, path, timeoutMs) {
  const controller = new AbortController();
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("OKX_PUBLIC_REQUEST_TIMEOUT"));
      }, timeoutMs);
    });
    const response = await Promise.race([
      fetchImpl(API_BASE2 + path, {
        method: "GET",
        headers: { accept: "application/json" },
        redirect: "error",
        signal: controller.signal
      }),
      timeout
    ]);
    if (!response || response.status !== 200 || response.ok !== true) fail8("OKX_PUBLIC_HTTP_ERROR");
    const declared = response.headers?.get?.("content-length");
    if (declared !== null && declared !== void 0) {
      const length = Number(declared);
      if (!Number.isSafeInteger(length) || length < 0 || length > MAX_RESPONSE_BYTES2) fail8("OKX_PUBLIC_RESPONSE_TOO_LARGE");
    }
    const type = response.headers?.get?.("content-type") ?? "";
    if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(type)) fail8("OKX_PUBLIC_CONTENT_TYPE_INVALID");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_RESPONSE_BYTES2) fail8("OKX_PUBLIC_RESPONSE_TOO_LARGE");
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      fail8("OKX_PUBLIC_JSON_INVALID");
    }
    if (!body || body.code !== "0" || !Array.isArray(body.data)) fail8("OKX_PUBLIC_API_ERROR");
    return body.data;
  } finally {
    clearTimeout(timer);
  }
}
__name(requestJson, "requestJson");
function createOkxPublicSwapClient({ fetchImpl = globalThis.fetch, timeoutMs = 5e3 } = {}) {
  if (typeof fetchImpl !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 3e4) {
    fail8("INVALID_OKX_PUBLIC_CLIENT_CONFIGURATION");
  }
  async function getInstrument(instId) {
    if (!ALLOWED_INSTRUMENTS3.has(instId)) fail8("INSTRUMENT_NOT_ALLOWED");
    const rows3 = await requestJson(fetchImpl, "/api/v5/public/instruments?instType=SWAP&instId=" + encodeURIComponent(instId), timeoutMs);
    const instrument = rows3.find((row) => row.instId === instId);
    if (!instrument || instrument.instType !== "SWAP" || instrument.settleCcy !== "USDT" || instrument.ctType !== "linear" || instrument.state !== "live") fail8("OKX_INSTRUMENT_NOT_TRADABLE");
    return Object.freeze({
      instrumentId: instrument.instId,
      // Preserve the exchange's exact decimal strings for the order payload
      // validator; numeric aliases below are for risk arithmetic only.
      instType: instrument.instType,
      ctType: instrument.ctType,
      ctVal: instrument.ctVal,
      ctValCcy: instrument.ctValCcy,
      settleCcy: instrument.settleCcy,
      lotSz: instrument.lotSz,
      minSz: instrument.minSz,
      tickSz: instrument.tickSz,
      contractValue: numeric(instrument.ctVal),
      contractValueCurrency: instrument.ctValCcy,
      settlementCurrency: instrument.settleCcy,
      contractType: instrument.ctType,
      lotSize: numeric(instrument.lotSz),
      minSize: numeric(instrument.minSz),
      tickSize: numeric(instrument.tickSz),
      state: instrument.state
    });
  }
  __name(getInstrument, "getInstrument");
  async function getMarketSnapshot(instId) {
    if (!ALLOWED_INSTRUMENTS3.has(instId)) fail8("INSTRUMENT_NOT_ALLOWED");
    const query = encodeURIComponent(instId);
    const [instrument, tickerRows, markRows, fundingRows] = await Promise.all([
      getInstrument(instId),
      requestJson(fetchImpl, "/api/v5/market/ticker?instId=" + query, timeoutMs),
      requestJson(fetchImpl, "/api/v5/public/mark-price?instType=SWAP&instId=" + query, timeoutMs),
      requestJson(fetchImpl, "/api/v5/public/funding-rate?instId=" + query, timeoutMs)
    ]);
    const ticker = tickerRows.find((row) => row.instId === instId);
    const mark = markRows.find((row) => row.instId === instId);
    const funding = fundingRows.find((row) => row.instId === instId);
    if (!ticker || !mark || !funding) fail8("OKX_MARKET_DATA_MISSING");
    const tickerTs = numeric(ticker.ts, "OKX_MARKET_TIMESTAMP_INVALID");
    const markTs = numeric(mark.ts, "OKX_MARKET_TIMESTAMP_INVALID");
    const fundingRate = Number(funding.fundingRate);
    if (!Number.isFinite(fundingRate) || typeof funding.nextFundingTime !== "string" || !/^\d+$/.test(funding.nextFundingTime)) {
      fail8("OKX_FUNDING_DATA_INVALID");
    }
    return Object.freeze({
      ...instrument,
      lastPrice: numeric(ticker.last),
      bidPrice: numeric(ticker.bidPx),
      askPrice: numeric(ticker.askPx),
      markPrice: numeric(mark.markPx),
      fundingRate,
      nextFundingTime: Number(funding.nextFundingTime),
      marketDataTimestamp: Math.min(tickerTs, markTs),
      source: "OKX_PUBLIC_REST",
      authenticated: false
    });
  }
  __name(getMarketSnapshot, "getMarketSnapshot");
  return Object.freeze({ getInstrument, getMarketSnapshot });
}
__name(createOkxPublicSwapClient, "createOkxPublicSwapClient");

// src/okx-demo-risk-state.js
var ALLOWED2 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
function fail9(c) {
  throw new Error(c);
}
__name(fail9, "fail");
function positive(v) {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) fail9("OKX_DEMO_RISK_STATE_INVALID");
  return v;
}
__name(positive, "positive");
function decimal(v) {
  if (typeof v !== "string" && typeof v !== "number" || typeof v === "string" && !v.trim()) fail9("OKX_DEMO_RISK_STATE_INVALID");
  const n = Number(v);
  if (!Number.isFinite(n)) fail9("OKX_DEMO_RISK_STATE_INVALID");
  return n;
}
__name(decimal, "decimal");
function buildOkxDemoFuturesRiskState({ mode, balance, positions, accountConfig, instruments, marketSnapshots, now = Date.now(), maxMarketDataAgeMs = 3e4, maxLeverage = 2, maxMarkPriceDivergencePct = 5e-3 } = {}) {
  if (mode !== "demo") fail9("DEMO_MODE_REQUIRED");
  const trusted4 = /* @__PURE__ */ __name((x) => x && x.mode === "demo" && x.readOnly === true && x.source === "OKX_DEMO_PRIVATE_REST" && Array.isArray(x.data), "trusted");
  if (!trusted4(balance) || balance.data.length !== 1 || !Array.isArray(balance.data[0].details)) fail9("UNTRUSTED_BALANCE_SNAPSHOT");
  if (!trusted4(positions)) fail9("UNTRUSTED_POSITIONS_SNAPSHOT");
  if (!trusted4(accountConfig) || accountConfig.data.length !== 1) fail9("UNTRUSTED_ACCOUNT_CONFIG");
  if (!Number.isFinite(now) || !Number.isFinite(maxMarketDataAgeMs) || maxMarketDataAgeMs < 0 || !Number.isFinite(maxLeverage) || maxLeverage < 1 || !Number.isFinite(maxMarkPriceDivergencePct) || maxMarkPriceDivergencePct < 0) fail9("INVALID_RECONCILIATION_CONFIGURATION");
  const config = accountConfig.data[0];
  if (config.acctLv !== "2" || !["long_short_mode", "net_mode"].includes(config.posMode)) fail9("OKX_ACCOUNT_MODE_NOT_SUPPORTED");
  const usdt = balance.data[0].details.filter((r) => r && r.ccy === "USDT");
  if (usdt.length !== 1) fail9("USDT_EQUITY_MISSING_OR_AMBIGUOUS");
  const equityUsdt = positive(decimal(usdt[0].eq));
  if (!instruments || typeof instruments !== "object" || !marketSnapshots || typeof marketSnapshots !== "object") fail9("MARKET_CONTEXT_REQUIRED");
  const openPositions = [], positionRisk = [], seen = /* @__PURE__ */ new Set();
  for (const row of positions.data) {
    if (!row || row.instType !== "SWAP" || !ALLOWED2.has(row.instId)) fail9("UNSUPPORTED_OPEN_POSITION");
    const raw = decimal(row.pos);
    if (raw === 0) continue;
    if (seen.has(row.instId)) fail9("DUPLICATE_POSITION_RECORD");
    seen.add(row.instId);
    if (row.ccy !== "USDT") fail9("POSITION_MARGIN_CURRENCY_NOT_USDT");
    if (row.mgnMode !== "isolated") fail9("CROSS_MARGIN_POSITION_BLOCKED");
    if (config.posMode === "net_mode" && row.posSide !== "net") fail9("POSITION_MODE_MISMATCH");
    if (config.posMode === "long_short_mode" && row.posSide !== "long" && row.posSide !== "short") fail9("POSITION_MODE_MISMATCH");
    const side = row.posSide === "net" ? raw > 0 ? "long" : "short" : row.posSide;
    if (!["long", "short"].includes(side) || row.posSide !== "net" && raw <= 0) fail9("POSITION_SIDE_INVALID");
    const contracts = Math.abs(raw), leverage = positive(decimal(row.lever));
    if (leverage > maxLeverage) fail9("POSITION_LEVERAGE_LIMIT");
    const marginUsdt = positive(decimal(row.margin)), liquidationPrice = positive(decimal(row.liqPx)), entryPrice = positive(decimal(row.avgPx)), positionMarkPrice = positive(decimal(row.markPx));
    const instrument = instruments[row.instId];
    if (!instrument || instrument.instrumentId !== row.instId || instrument.contractType !== "linear" || instrument.settlementCurrency !== "USDT") fail9("INSTRUMENT_METADATA_UNTRUSTED");
    const contractValue = positive(instrument.contractValue), snapshot = marketSnapshots[row.instId];
    if (!snapshot || snapshot.instrumentId !== row.instId) fail9("MARKET_SNAPSHOT_MISSING");
    const markPrice = positive(snapshot.markPrice);
    if (!Number.isFinite(snapshot.marketDataTimestamp) || snapshot.marketDataTimestamp > now || now - snapshot.marketDataTimestamp > maxMarketDataAgeMs) fail9("MARKET_SNAPSHOT_STALE");
    if (Math.abs(positionMarkPrice - markPrice) / markPrice > maxMarkPriceDivergencePct) fail9("POSITION_MARK_PRICE_DIVERGENCE");
    const notionalUsdt = contracts * contractValue * markPrice;
    if (!Number.isFinite(notionalUsdt) || notionalUsdt <= 0) fail9("POSITION_NOTIONAL_INVALID");
    openPositions.push(Object.freeze({ instrumentId: row.instId, notionalUsdt, marginUsdt }));
    positionRisk.push(Object.freeze({ instrumentId: row.instId, side, contracts, entryPrice, markPrice, liquidationPrice, leverage, marginMode: "isolated", source: "OKX_DEMO_PRIVATE_REST" }));
  }
  const totalExposureUsdt = openPositions.reduce((s, p) => s + p.notionalUsdt, 0), usedMarginUsdt = openPositions.reduce((s, p) => s + p.marginUsdt, 0);
  if (!Number.isFinite(totalExposureUsdt) || !Number.isFinite(usedMarginUsdt)) fail9("POSITION_TOTALS_INVALID");
  return Object.freeze({ mode: "demo", source: "OKX_DEMO_RECONCILIATION", readOnly: true, equityUsdt, openPositions: Object.freeze(openPositions), positionRisk: Object.freeze(positionRisk), totalExposureUsdt, usedMarginUsdt, accountMode: "futures", positionMode: config.posMode, reconciledAt: now });
}
__name(buildOkxDemoFuturesRiskState, "buildOkxDemoFuturesRiskState");

// src/okx-demo-risk-state-provider.js
var ALLOWED3 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
function fail10(c) {
  throw new Error(c);
}
__name(fail10, "fail");
function trusted(x) {
  return x && x.mode === "demo" && x.readOnly === true && x.source === "OKX_DEMO_PRIVATE_REST" && Array.isArray(x.data);
}
__name(trusted, "trusted");
function numeric2(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) fail10("LEVERAGE_INFO_INVALID");
  return n;
}
__name(numeric2, "numeric");
function strategyMetrics(x) {
  if (!x || typeof x !== "object") fail10("STRATEGY_RISK_METRICS_REQUIRED");
  for (const k of ["dailyRealizedLossUsdt", "weeklyRealizedLossUsdt", "strategyDrawdownUsdt"]) {
    if (typeof x[k] !== "number" || !Number.isFinite(x[k]) || x[k] < 0) fail10("STRATEGY_RISK_METRICS_INVALID");
  }
  return { dailyRealizedLossUsdt: x.dailyRealizedLossUsdt, weeklyRealizedLossUsdt: x.weeklyRealizedLossUsdt, strategyDrawdownUsdt: x.strategyDrawdownUsdt };
}
__name(strategyMetrics, "strategyMetrics");
function positionSignature(rows3) {
  const active = rows3.filter((row) => row && Number(row.pos) !== 0).map((row) => {
    if (!ALLOWED3.has(row.instId) || row.instType !== "SWAP") fail10("UNSUPPORTED_OPEN_POSITION");
    const pos = Number(row.pos);
    if (!Number.isFinite(pos)) fail10("POSITION_SNAPSHOT_INVALID");
    if (!["net", "long", "short"].includes(row.posSide) || !["isolated", "cross"].includes(row.mgnMode)) fail10("POSITION_SNAPSHOT_INVALID");
    return { instId: row.instId, posSide: row.posSide, mgnMode: row.mgnMode, ccy: row.ccy ?? "", pos };
  });
  active.sort((a, b) => (a.instId + a.posSide).localeCompare(b.instId + b.posSide));
  if (new Set(active.map((x) => x.instId + "|" + x.posSide)).size !== active.length) fail10("DUPLICATE_POSITION_RECORD");
  return JSON.stringify(active);
}
__name(positionSignature, "positionSignature");
function createOkxDemoRiskStateProvider({ mode, accountClient, publicClient, getStrategyRiskMetrics, clock = /* @__PURE__ */ __name(() => Date.now(), "clock"), maxMarketDataAgeMs = 3e4, maxAccountSnapshotAgeMs = 5e3, maxLeverage = 2 } = {}) {
  if (mode !== "demo") fail10("DEMO_MODE_REQUIRED");
  if (!accountClient || !["getAccountPositionRisk", "getPositions", "getAccountConfig", "getLeverageInfo"].every((k) => typeof accountClient[k] === "function")) fail10("DEMO_ACCOUNT_CLIENT_REQUIRED");
  if (!publicClient || typeof publicClient.getInstrument !== "function" || typeof publicClient.getMarketSnapshot !== "function") fail10("PUBLIC_MARKET_CLIENT_REQUIRED");
  if (typeof getStrategyRiskMetrics !== "function" || typeof clock !== "function") fail10("STRATEGY_RISK_LEDGER_REQUIRED");
  if (!Number.isFinite(maxAccountSnapshotAgeMs) || maxAccountSnapshotAgeMs < 0) fail10("INVALID_ACCOUNT_SNAPSHOT_AGE");
  return /* @__PURE__ */ __name(async function getRiskState() {
    const [accountPositionRisk, detailedPositions, accountConfig] = await Promise.all([accountClient.getAccountPositionRisk(), accountClient.getPositions(), accountClient.getAccountConfig()]);
    if (!trusted(accountPositionRisk) || accountPositionRisk.data.length !== 1 || !trusted(detailedPositions) || !trusted(accountConfig) || accountConfig.data.length !== 1) fail10("UNTRUSTED_DEMO_ACCOUNT_RESPONSE");
    const snapshot = accountPositionRisk.data[0], now = clock(), snapshotTimestamp = Number(snapshot.ts);
    if (!Number.isFinite(now) || !Number.isSafeInteger(snapshotTimestamp) || snapshotTimestamp <= 0 || snapshotTimestamp > now || now - snapshotTimestamp > maxAccountSnapshotAgeMs) fail10("ACCOUNT_POSITION_SNAPSHOT_STALE");
    if (!Array.isArray(snapshot.balData) || !Array.isArray(snapshot.posData)) fail10("OKX_DEMO_ACCOUNT_POSITION_RISK_INVALID");
    if (positionSignature(snapshot.posData) !== positionSignature(detailedPositions.data)) fail10("ACCOUNT_POSITION_SNAPSHOT_MISMATCH");
    const balance = Object.freeze({ source: "OKX_DEMO_PRIVATE_REST", mode: "demo", readOnly: true, data: [{ details: snapshot.balData }] });
    const positions = detailedPositions;
    const active = [...new Set(positions.data.filter((row) => row && Number(row.pos) !== 0).map((row) => row.instId))];
    const instruments = {}, marketSnapshots = {};
    await Promise.all(active.map(async (instId) => {
      const [instrument, marketSnapshot, leverage] = await Promise.all([
        publicClient.getInstrument(instId),
        publicClient.getMarketSnapshot(instId),
        accountClient.getLeverageInfo(instId)
      ]);
      if (!leverage || !trusted(leverage) || !leverage.data.length) fail10("UNTRUSTED_LEVERAGE_RESPONSE");
      const rows3 = positions.data.filter((row) => row.instId === instId && Number(row.pos) !== 0);
      for (const pos of rows3) {
        const side = pos.posSide === "net" ? Number(pos.pos) > 0 ? "long" : "short" : pos.posSide;
        const match = leverage.data.find((row) => row.instId === instId && row.mgnMode === "isolated" && row.posSide === pos.posSide);
        if (!match || numeric2(match.lever) !== numeric2(pos.lever) || !["long", "short"].includes(side)) fail10("LEVERAGE_CONFIGURATION_MISMATCH");
      }
      instruments[instId] = instrument;
      marketSnapshots[instId] = marketSnapshot;
    }));
    const reconciled = buildOkxDemoFuturesRiskState({ mode, balance, positions, accountConfig, instruments, marketSnapshots, now, maxMarketDataAgeMs, maxLeverage });
    return Object.freeze({ ...reconciled, ...strategyMetrics(await getStrategyRiskMetrics()), accountSnapshotTimestamp: snapshotTimestamp });
  }, "getRiskState");
}
__name(createOkxDemoRiskStateProvider, "createOkxDemoRiskStateProvider");

// src/strategy-risk-metrics-provider.js
function createStrategyRiskMetricsProvider({ ledger, getRiskWindow } = {}) {
  if (!ledger || typeof ledger.getRiskMetrics !== "function") throw new Error("STRATEGY_LEDGER_REQUIRED");
  if (typeof getRiskWindow !== "function") throw new Error("TRUSTED_RISK_WINDOW_PROVIDER_REQUIRED");
  return /* @__PURE__ */ __name(async function getStrategyRiskMetrics() {
    const window = await getRiskWindow();
    if (!window || typeof window !== "object") throw new Error("RISK_WINDOW_INVALID");
    const metrics = await ledger.getRiskMetrics(window);
    if (!metrics || typeof metrics !== "object" || metrics.readOnly !== true || !["SQLITE_STRATEGY_LEDGER", "OKX_DEMO_DURABLE_STRATEGY_LEDGER"].includes(metrics.source) || typeof metrics.currentEquityUsdt !== "number" || !Number.isFinite(metrics.currentEquityUsdt) || metrics.currentEquityUsdt <= 0 || !Number.isSafeInteger(metrics.equitySnapshotAt) || metrics.equitySnapshotAt <= 0) {
      throw new Error("STRATEGY_RISK_METRICS_INVALID");
    }
    for (const key of ["dailyRealizedLossUsdt", "weeklyRealizedLossUsdt", "strategyDrawdownUsdt"]) {
      if (typeof metrics[key] !== "number" || !Number.isFinite(metrics[key]) || metrics[key] < 0) throw new Error("STRATEGY_RISK_METRICS_INVALID");
    }
    return Object.freeze({
      dailyRealizedLossUsdt: metrics.dailyRealizedLossUsdt,
      weeklyRealizedLossUsdt: metrics.weeklyRealizedLossUsdt,
      strategyDrawdownUsdt: metrics.strategyDrawdownUsdt,
      currentEquityUsdt: metrics.currentEquityUsdt,
      equitySnapshotAt: metrics.equitySnapshotAt,
      source: metrics.source,
      readOnly: metrics.readOnly
    });
  }, "getStrategyRiskMetrics");
}
__name(createStrategyRiskMetricsProvider, "createStrategyRiskMetricsProvider");

// src/futures-risk-engine.js
var DEFAULT_FUTURES_POLICY = Object.freeze({
  capitalUsdt: 50,
  maxLossPerTradeUsdt: 0.25,
  dailyLossLimitUsdt: 0.5,
  weeklyLossLimitUsdt: 1,
  maxDrawdownUsdt: 2.5,
  maxConcurrentPositions: 2,
  maxPositionNotionalUsdt: 25,
  maxAggregateExposureUsdt: 50,
  allowedInstruments: ["BTC-USDT-SWAP", "ETH-USDT-SWAP"],
  allowedSides: ["long", "short"],
  allowedOrderTypes: ["limit"],
  allowedMarginModes: ["isolated"],
  maxLeverage: 2,
  minRewardRisk: 1.5,
  maxMarketDataAgeMs: 3e4,
  minLiquidationBufferPct: 0.02,
  roundTripFeeReserveRate: 1e-3,
  fundingReserveRate: 1e-3
});
var positive2 = /* @__PURE__ */ __name((n) => Number.isFinite(n) && n > 0, "positive");
var nonNegative = /* @__PURE__ */ __name((n) => Number.isFinite(n) && n >= 0, "nonNegative");
var deny = /* @__PURE__ */ __name((reason) => ({ approved: false, reasons: [reason] }), "deny");
var validPolicy = /* @__PURE__ */ __name((p) => p && typeof p === "object" && positive2(p.capitalUsdt) && positive2(p.maxLossPerTradeUsdt) && positive2(p.dailyLossLimitUsdt) && positive2(p.weeklyLossLimitUsdt) && positive2(p.maxDrawdownUsdt) && Number.isInteger(p.maxConcurrentPositions) && p.maxConcurrentPositions > 0 && positive2(p.maxPositionNotionalUsdt) && positive2(p.maxAggregateExposureUsdt) && Number.isInteger(p.maxLeverage) && p.maxLeverage >= 1 && positive2(p.minRewardRisk) && nonNegative(p.maxMarketDataAgeMs) && nonNegative(p.minLiquidationBufferPct) && nonNegative(p.roundTripFeeReserveRate) && nonNegative(p.fundingReserveRate) && Array.isArray(p.allowedInstruments) && p.allowedInstruments.length > 0 && Array.isArray(p.allowedSides) && p.allowedSides.length > 0 && Array.isArray(p.allowedOrderTypes) && p.allowedOrderTypes.length > 0 && Array.isArray(p.allowedMarginModes) && p.allowedMarginModes.length > 0, "validPolicy");
function evaluateFuturesProposal(p, s = {}, policy = DEFAULT_FUTURES_POLICY, now = Date.now()) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return deny("INVALID_PROPOSAL");
  if (!validPolicy(policy)) return deny("INVALID_POLICY");
  if (!s || s.mode !== "demo" || s.readOnly !== true || s.source !== "OKX_DEMO_RECONCILIATION") return deny("UNTRUSTED_RISK_STATE");
  if (!["dailyRealizedLossUsdt", "weeklyRealizedLossUsdt", "strategyDrawdownUsdt"].every((key) => Object.hasOwn(s, key) && nonNegative(s[key]))) {
    return deny("STRATEGY_RISK_METRICS_REQUIRED");
  }
  if (!policy.allowedInstruments.includes(p.instrumentId)) return deny("INSTRUMENT_NOT_ALLOWED");
  if (!policy.allowedSides.includes(p.side)) return deny("SIDE_NOT_ALLOWED");
  if (!policy.allowedOrderTypes.includes(p.orderType)) return deny("ORDER_TYPE_NOT_ALLOWED");
  if (!policy.allowedMarginModes.includes(p.marginMode)) return deny("MARGIN_MODE_NOT_ALLOWED");
  if (!Number.isInteger(p.leverage) || p.leverage < 1 || p.leverage > policy.maxLeverage) return deny("LEVERAGE_LIMIT");
  if (!positive2(p.contracts) || !positive2(p.contractValue) || !positive2(p.entryPrice) || !positive2(p.markPrice) || !positive2(p.stopLossPrice) || !positive2(p.takeProfitPrice) || !positive2(p.liquidationPrice)) return deny("INVALID_CONTRACT_OR_PRICE");
  if (!Number.isFinite(p.marketDataTimestamp) || !Number.isFinite(now) || p.marketDataTimestamp > now) return deny("INVALID_MARKET_DATA_TIMESTAMP");
  if (now - p.marketDataTimestamp > policy.maxMarketDataAgeMs) return deny("STALE_MARKET_DATA");
  const isLong = p.side === "long";
  if (isLong) {
    if (!(p.stopLossPrice < p.entryPrice && p.takeProfitPrice > p.entryPrice && p.liquidationPrice < p.stopLossPrice)) return deny("INVALID_LONG_PRICE_ORDER");
    if ((p.stopLossPrice - p.liquidationPrice) / p.entryPrice < policy.minLiquidationBufferPct) {
      return deny("LIQUIDATION_BUFFER_TOO_SMALL");
    }
  } else {
    if (!(p.stopLossPrice > p.entryPrice && p.takeProfitPrice < p.entryPrice && p.liquidationPrice > p.stopLossPrice)) return deny("INVALID_SHORT_PRICE_ORDER");
    if ((p.liquidationPrice - p.stopLossPrice) / p.entryPrice < policy.minLiquidationBufferPct) {
      return deny("LIQUIDATION_BUFFER_TOO_SMALL");
    }
  }
  const notional = p.contracts * p.contractValue * p.entryPrice;
  const stopDistance = Math.abs(p.entryPrice - p.stopLossPrice);
  const targetDistance = Math.abs(p.takeProfitPrice - p.entryPrice);
  const grossLoss = p.contracts * p.contractValue * stopDistance;
  const grossReward = p.contracts * p.contractValue * targetDistance;
  const feeReserve = notional * policy.roundTripFeeReserveRate;
  const fundingReserve = notional * policy.fundingReserveRate;
  const modeledLoss = grossLoss + feeReserve + fundingReserve;
  const marginRequired = notional / p.leverage;
  const rewardRisk = grossReward / modeledLoss;
  if (![notional, grossLoss, grossReward, feeReserve, fundingReserve, modeledLoss, marginRequired, rewardRisk].every(Number.isFinite) || !positive2(notional) || !positive2(grossLoss) || !positive2(grossReward) || !positive2(modeledLoss)) {
    return deny("INVALID_RISK_METRICS");
  }
  if (notional > policy.maxPositionNotionalUsdt) return deny("POSITION_NOTIONAL_LIMIT");
  if (modeledLoss > policy.maxLossPerTradeUsdt) return deny("PER_TRADE_LOSS_LIMIT");
  if (!positive2(s.equityUsdt)) return deny("INVALID_SIMULATED_EQUITY");
  const riskCapitalUsdt = Math.min(s.equityUsdt, policy.capitalUsdt);
  if (marginRequired > riskCapitalUsdt) return deny("INSUFFICIENT_SIMULATED_MARGIN");
  const dailyLoss = s.dailyRealizedLossUsdt;
  const weeklyLoss = s.weeklyRealizedLossUsdt;
  const drawdown = s.strategyDrawdownUsdt;
  if (dailyLoss >= policy.dailyLossLimitUsdt) return deny("DAILY_LOSS_STOP");
  if (weeklyLoss >= policy.weeklyLossLimitUsdt) return deny("WEEKLY_LOSS_STOP");
  if (drawdown >= policy.maxDrawdownUsdt) return deny("DRAWDOWN_STOP");
  const positions = s.openPositions ?? [];
  if (!Array.isArray(positions)) return deny("INVALID_POSITION_STATE");
  if (positions.length >= policy.maxConcurrentPositions) return deny("CONCURRENT_POSITION_LIMIT");
  let exposure = 0;
  let usedMargin = 0;
  for (const position of positions) {
    if (!position || typeof position.instrumentId !== "string" || !positive2(position.notionalUsdt) || !positive2(position.marginUsdt)) return deny("INVALID_POSITION_STATE");
    if (position.instrumentId === p.instrumentId) return deny("DUPLICATE_OPEN_INSTRUMENT");
    exposure += position.notionalUsdt;
    usedMargin += position.marginUsdt;
    if (!Number.isFinite(exposure) || !Number.isFinite(usedMargin)) return deny("INVALID_POSITION_STATE");
  }
  if (exposure + notional > policy.maxAggregateExposureUsdt) return deny("AGGREGATE_EXPOSURE_LIMIT");
  if (usedMargin + marginRequired > riskCapitalUsdt) return deny("INSUFFICIENT_SIMULATED_MARGIN");
  if (!Number.isFinite(rewardRisk) || rewardRisk < policy.minRewardRisk) return deny("REWARD_RISK_TOO_LOW");
  return {
    approved: true,
    reasons: [],
    metrics: {
      notionalUsdt: notional,
      marginRequiredUsdt: marginRequired,
      modeledLossUsdt: modeledLoss,
      grossRewardUsdt: grossReward,
      feeReserveUsdt: feeReserve,
      fundingReserveUsdt: fundingReserve,
      rewardRisk,
      leverage: p.leverage,
      marginMode: p.marginMode,
      riskCapitalUsdt
    }
  };
}
__name(evaluateFuturesProposal, "evaluateFuturesProposal");

// src/okx-demo-execution-proposal-service.js
function fail11(code) {
  throw new Error(code);
}
__name(fail11, "fail");
var positive3 = /* @__PURE__ */ __name((value) => typeof value === "number" && Number.isFinite(value) && value > 0, "positive");
var decimalNumber = /* @__PURE__ */ __name((value) => {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) fail11("INVALID_PROPOSAL_DECIMAL");
  const result = Number(value);
  if (!positive3(result)) fail11("INVALID_PROPOSAL_DECIMAL");
  return result;
}, "decimalNumber");
async function createOkxDemoExecutionProposal({
  mode,
  intentId,
  accountScopeId,
  proposal,
  instrument,
  riskState,
  ledger,
  policy = DEFAULT_FUTURES_POLICY,
  now = Date.now(),
  expiresAt,
  maxSnapshotAgeMs = 5e3
} = {}) {
  if (mode !== "demo") fail11("DEMO_MODE_REQUIRED");
  if (!ledger || typeof ledger.createIntent !== "function") fail11("DURABLE_EXECUTION_LEDGER_REQUIRED");
  if (typeof intentId !== "string" || !intentId.trim() || typeof accountScopeId !== "string" || !accountScopeId.trim() || !proposal || typeof proposal !== "object" || !instrument || typeof instrument !== "object" || !riskState || riskState.mode !== "demo" || riskState.readOnly !== true || riskState.source !== "OKX_DEMO_RECONCILIATION" || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || !Number.isSafeInteger(maxSnapshotAgeMs) || maxSnapshotAgeMs < 1 || !Number.isSafeInteger(riskState.accountSnapshotTimestamp) || riskState.accountSnapshotTimestamp > now || now - riskState.accountSnapshotTimestamp > maxSnapshotAgeMs || !Array.isArray(riskState.openPositions)) fail11("TRUSTED_DEMO_RISK_STATE_REQUIRED");
  const contracts = decimalNumber(proposal.contracts);
  const contractValue = decimalNumber(instrument.ctVal);
  const entryPrice = decimalNumber(proposal.entryPrice);
  const markPrice = decimalNumber(proposal.markPrice);
  const stopLossPrice = decimalNumber(proposal.stopLossPrice);
  const takeProfitPrice = decimalNumber(proposal.takeProfitPrice);
  const liquidationPrice = decimalNumber(proposal.liquidationPrice);
  const riskProposal = {
    instrumentId: proposal.instrumentId,
    side: proposal.direction,
    orderType: proposal.orderType ?? "limit",
    marginMode: proposal.marginMode ?? "isolated",
    leverage: proposal.leverage,
    contracts,
    contractValue,
    entryPrice,
    markPrice,
    stopLossPrice,
    takeProfitPrice,
    liquidationPrice,
    marketDataTimestamp: proposal.marketDataTimestamp
  };
  const risk = evaluateFuturesProposal(riskProposal, riskState, policy, now);
  if (risk.approved !== true) {
    return Object.freeze({ created: false, status: "RISK_REJECTED", risk });
  }
  const built = prepareOkxDemoSwapLimitOrder({
    mode: "demo",
    positionMode: riskState.positionMode,
    proposal,
    instrument,
    maxNotionalUsdt: policy.maxPositionNotionalUsdt
  });
  const bodyJson = JSON.stringify(built.body);
  const algo = built.body.attachAlgoOrds[0];
  const immutableProposal = {
    mode: "demo",
    product: "SWAP",
    accountScopeId,
    instrumentId: proposal.instrumentId,
    direction: proposal.direction,
    positionMode: riskState.positionMode,
    posSide: built.body.posSide ?? "net",
    side: riskProposal.side,
    marginMode: "isolated",
    orderType: "limit",
    leverage: proposal.leverage,
    notionalUsdt: built.checks.notionalUsdt,
    contractValue: instrument.ctVal,
    clientOrderId: built.body.clOrdId,
    algoClientOrderId: algo.attachAlgoClOrdId,
    sz: built.body.sz,
    px: built.body.px,
    tpTriggerPx: algo.tpTriggerPx,
    slTriggerPx: algo.slTriggerPx,
    triggerPxType: "mark",
    entryPrice: proposal.entryPrice,
    markPrice: proposal.markPrice,
    stopLossPrice: proposal.stopLossPrice,
    takeProfitPrice: proposal.takeProfitPrice,
    liquidationPrice: proposal.liquidationPrice,
    orderBodyJson: bodyJson,
    marketDataTimestamp: proposal.marketDataTimestamp,
    accountSnapshotTimestamp: riskState.accountSnapshotTimestamp,
    instrumentMetadata: {
      instrumentId: instrument.instrumentId,
      instType: instrument.instType,
      ctType: instrument.ctType,
      ctVal: instrument.ctVal,
      ctValCcy: instrument.ctValCcy,
      settleCcy: instrument.settleCcy,
      lotSz: instrument.lotSz,
      minSz: instrument.minSz,
      tickSz: instrument.tickSz
    }
  };
  const ledgerPolicy = { ...policy, maxSnapshotAgeMs };
  const intent = await ledger.createIntent({
    intentId,
    proposal: immutableProposal,
    riskDecision: {
      approved: true,
      policy: ledgerPolicy,
      snapshot: {
        observedAt: riskState.accountSnapshotTimestamp,
        openPositions: riskState.openPositions
      },
      metrics: risk.metrics
    },
    now,
    expiresAt
  });
  return Object.freeze({
    created: true,
    status: "AWAITING_HUMAN_APPROVAL",
    intent,
    risk,
    payloadChecks: built.checks,
    orderBody: built.body
  });
}
__name(createOkxDemoExecutionProposal, "createOkxDemoExecutionProposal");

// src/okx-demo-execution-coordinator.js
function fail12(code) {
  throw new Error(code);
}
__name(fail12, "fail");
var ALLOWED4 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
function makeId(cryptoProvider, prefix = "") {
  const uuid = cryptoProvider?.randomUUID?.();
  if (typeof uuid !== "string" || !uuid) fail12("SECURE_RANDOM_UNAVAILABLE");
  return prefix + uuid.replaceAll("-", "").slice(0, 32);
}
__name(makeId, "makeId");
function createOkxDemoExecutionCoordinator({
  mode,
  accountScopeId,
  getRiskState,
  publicClient,
  ledger,
  approvalGate,
  executionClient,
  reconciler,
  policy = DEFAULT_FUTURES_POLICY,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  approvalTtlMs = 6e4,
  maxSnapshotAgeMs = 5e3
} = {}) {
  if (mode !== "demo") fail12("DEMO_MODE_REQUIRED");
  if (typeof accountScopeId !== "string" || !accountScopeId.trim() || typeof getRiskState !== "function" || !publicClient || !["getInstrument", "getMarketSnapshot"].every((k) => typeof publicClient[k] === "function") || !ledger || typeof ledger.createIntent !== "function" || !approvalGate || typeof approvalGate.approve !== "function" || typeof approvalGate.reject !== "function" || !executionClient || typeof executionClient.submitApprovedIntent !== "function" || !reconciler || typeof reconciler.reconcileIntent !== "function" || typeof clock !== "function" || !Number.isSafeInteger(approvalTtlMs) || approvalTtlMs < 1e3 || !Number.isSafeInteger(maxSnapshotAgeMs) || maxSnapshotAgeMs < 1 || !cryptoProvider?.randomUUID) fail12("INVALID_DEMO_EXECUTION_COORDINATOR");
  async function propose(input = {}) {
    const proposal = input.proposal;
    if (!proposal || typeof proposal !== "object" || !ALLOWED4.has(proposal.instrumentId)) fail12("INVALID_PROPOSAL");
    const [instrument, marketSnapshot, riskState] = await Promise.all([
      publicClient.getInstrument(proposal.instrumentId),
      publicClient.getMarketSnapshot(proposal.instrumentId),
      getRiskState()
    ]);
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) fail12("INVALID_COORDINATOR_CLOCK");
    if (!marketSnapshot || marketSnapshot.source !== "OKX_PUBLIC_REST" || marketSnapshot.authenticated !== false || marketSnapshot.instrumentId !== proposal.instrumentId || !Number.isFinite(marketSnapshot.markPrice) || marketSnapshot.markPrice <= 0 || !Number.isSafeInteger(marketSnapshot.marketDataTimestamp) || marketSnapshot.marketDataTimestamp > now || now - marketSnapshot.marketDataTimestamp > policy.maxMarketDataAgeMs) {
      fail12("FRESH_PUBLIC_MARKET_SNAPSHOT_REQUIRED");
    }
    const intentId = makeId(cryptoProvider, "demo-");
    const clientOrderId = makeId(cryptoProvider);
    let algoClientOrderId = makeId(cryptoProvider);
    if (algoClientOrderId === clientOrderId) algoClientOrderId = makeId(cryptoProvider);
    const approvedInput = {
      ...proposal,
      markPrice: String(marketSnapshot.markPrice),
      marketDataTimestamp: marketSnapshot.marketDataTimestamp,
      clientOrderId,
      attachAlgoClientOrderId: algoClientOrderId
    };
    return createOkxDemoExecutionProposal({
      mode: "demo",
      intentId,
      accountScopeId,
      proposal: approvedInput,
      instrument,
      riskState,
      ledger,
      policy,
      now,
      expiresAt: now + approvalTtlMs,
      maxSnapshotAgeMs
    });
  }
  __name(propose, "propose");
  async function approve(input) {
    return approvalGate.approve(input);
  }
  __name(approve, "approve");
  async function reject(input) {
    return approvalGate.reject(input);
  }
  __name(reject, "reject");
  async function submitApproved(input = {}) {
    if (typeof input.intentId !== "string" || !input.intentId.trim() || typeof input.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(input.fingerprint)) {
      fail12("INVALID_SUBMISSION_REQUEST");
    }
    return executionClient.submitApprovedIntent(input);
  }
  __name(submitApproved, "submitApproved");
  async function reconcile(intentId) {
    return reconciler.reconcileIntent(intentId);
  }
  __name(reconcile, "reconcile");
  return Object.freeze({
    mode: "demo",
    propose,
    approve,
    reject,
    submitApproved,
    reconcile
  });
}
__name(createOkxDemoExecutionCoordinator, "createOkxDemoExecutionCoordinator");

// src/okx-demo-durable-approval-gate.js
function fail13(code) {
  throw new Error(code);
}
__name(fail13, "fail");
var text = /* @__PURE__ */ __name((value) => typeof value === "string" && value.trim().length > 0, "text");
function createOkxDemoDurableApprovalGate({ ledger, authenticateRequest } = {}) {
  if (!ledger || typeof ledger.approveIntent !== "function" || typeof ledger.rejectIntent !== "function" || typeof authenticateRequest !== "function") fail13("INVALID_DURABLE_APPROVAL_GATE");
  async function principalFor(request) {
    if (!request || typeof request.headers?.get !== "function") return null;
    let principal;
    try {
      principal = await authenticateRequest(request);
    } catch {
      return null;
    }
    if (!principal || !text(principal.subject) || !Array.isArray(principal.roles) || !principal.roles.includes("reviewer") || typeof principal.sessionSecret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(principal.sessionSecret)) return null;
    return { subject: principal.subject, sessionSecret: principal.sessionSecret };
  }
  __name(principalFor, "principalFor");
  async function approve({ request, intentId, fingerprint, confirmationPhrase } = {}) {
    const principal = await principalFor(request);
    if (!principal) return Object.freeze({ approved: false, reason: "AUTHENTICATION_REQUIRED" });
    try {
      return await ledger.approveIntent({
        intentId,
        fingerprint,
        confirmationPhrase,
        sessionSecret: principal.sessionSecret
      });
    } catch {
      return Object.freeze({ approved: false, reason: "DURABLE_APPROVAL_FAILED" });
    }
  }
  __name(approve, "approve");
  async function reject({ request, intentId, fingerprint, confirmationPhrase } = {}) {
    const principal = await principalFor(request);
    if (!principal) return Object.freeze({ rejected: false, reason: "AUTHENTICATION_REQUIRED" });
    try {
      return await ledger.rejectIntent({
        intentId,
        fingerprint,
        confirmationPhrase,
        sessionSecret: principal.sessionSecret
      });
    } catch {
      return Object.freeze({ rejected: false, reason: "DURABLE_REJECTION_FAILED" });
    }
  }
  __name(reject, "reject");
  return Object.freeze({ approve, reject });
}
__name(createOkxDemoDurableApprovalGate, "createOkxDemoDurableApprovalGate");

// src/okx-demo-execution-client.js
var API_BASE3 = "https://openapi.okx.com";
var ORDER_PATH2 = "/api/v5/trade/order";
var MAX_RESPONSE_BYTES3 = 32768;
function fail14(code) {
  throw new Error(code);
}
__name(fail14, "fail");
var text2 = /* @__PURE__ */ __name((value) => typeof value === "string" && value.trim().length > 0, "text");
async function readJson(response) {
  if (!response || response.status !== 200 || response.ok !== true) fail14("OKX_DEMO_ORDER_HTTP_UNRESOLVED");
  const contentType = response.headers?.get?.("content-type") ?? "";
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType)) fail14("OKX_DEMO_ORDER_CONTENT_TYPE_INVALID");
  const length = response.headers?.get?.("content-length");
  if (length !== null && length !== void 0) {
    const n = Number(length);
    if (!Number.isSafeInteger(n) || n < 0 || n > MAX_RESPONSE_BYTES3) fail14("OKX_DEMO_ORDER_RESPONSE_TOO_LARGE");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_RESPONSE_BYTES3) fail14("OKX_DEMO_ORDER_RESPONSE_TOO_LARGE");
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail14("OKX_DEMO_ORDER_RESPONSE_INVALID");
  }
}
__name(readJson, "readJson");
function createOkxDemoExecutionClient({
  mode,
  writeEnabled,
  signer,
  signerAuthority,
  ledger,
  getReconciledState,
  getLeverageInfo,
  policy,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8e3,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  if (mode !== "demo") fail14("DEMO_MODE_REQUIRED");
  if (writeEnabled !== true) fail14("DEMO_ORDER_WRITES_DISABLED");
  if (!signer || signer.mode !== "demo" || signer.writeEnabled !== true || typeof signer.signOrder !== "function" || !signerAuthority || typeof signerAuthority !== "object" || !ledger || !["getIntent", "claimSubmission", "recordSubmissionOutcome"].every((k) => typeof ledger[k] === "function") || typeof getReconciledState !== "function" || typeof getLeverageInfo !== "function" || !policy || typeof fetchImpl !== "function" || typeof clock !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 3e4) {
    fail14("INVALID_OKX_DEMO_EXECUTION_CLIENT");
  }
  async function submitApprovedIntent({ intentId, fingerprint } = {}) {
    if (!text2(intentId) || typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) {
      fail14("INVALID_SUBMISSION_REQUEST");
    }
    const intent = await ledger.getIntent(intentId);
    if (!intent || intent.state !== "APPROVED" || intent.fingerprint !== fingerprint) {
      fail14("APPROVED_INTENT_REQUIRED");
    }
    const proposal = intent.proposal;
    if (!proposal || proposal.mode !== "demo" || proposal.product !== "SWAP" || proposal.accountScopeId === void 0 || !text2(proposal.orderBodyJson) || !text2(proposal.clientOrderId)) fail14("APPROVED_DEMO_PROPOSAL_INVALID");
    const [state, leverageResult] = await Promise.all([
      getReconciledState(),
      getLeverageInfo(proposal.instrumentId)
    ]);
    if (!state || state.mode !== "demo" || state.readOnly !== true || state.source !== "OKX_DEMO_RECONCILIATION" || !Number.isSafeInteger(state.accountSnapshotTimestamp) || !Array.isArray(state.openPositions)) fail14("FRESH_DEMO_RISK_STATE_REQUIRED");
    if (!leverageResult || leverageResult.mode !== "demo" || leverageResult.readOnly !== true || leverageResult.source !== "OKX_DEMO_PRIVATE_REST" || !Array.isArray(leverageResult.data) || !Number.isFinite(proposal.leverage) || proposal.leverage <= 0) fail14("TRUSTED_ISOLATED_LEVERAGE_REQUIRED");
    const expectedPosSide = proposal.positionMode === "net_mode" ? "net" : proposal.positionMode === "long_short_mode" ? proposal.direction : null;
    const leverageRows = leverageResult.data.filter((row) => row && row.instId === proposal.instrumentId && row.mgnMode === "isolated" && row.posSide === expectedPosSide);
    if (leverageRows.length !== 1 || typeof leverageRows[0].lever !== "string" || !/^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/.test(leverageRows[0].lever) || Number(leverageRows[0].lever) !== proposal.leverage) fail14("APPROVED_LEVERAGE_MISMATCH");
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) fail14("INVALID_EXECUTION_CLOCK");
    if (!Number.isSafeInteger(proposal.marketDataTimestamp) || !Number.isSafeInteger(policy.maxMarketDataAgeMs) || policy.maxMarketDataAgeMs < 1 || proposal.marketDataTimestamp > now || now - proposal.marketDataTimestamp > policy.maxMarketDataAgeMs) {
      fail14("APPROVED_MARKET_DATA_STALE");
    }
    const claim = await ledger.claimSubmission({
      intentId,
      fingerprint,
      reconciledState: { observedAt: state.accountSnapshotTimestamp, openPositions: state.openPositions },
      policy,
      now
    });
    if (!claim?.claimed || claim.state !== "SUBMITTING" || claim.clOrdId !== proposal.clientOrderId) {
      return Object.freeze({ submitted: false, status: claim?.reason || "SUBMISSION_CLAIM_REJECTED" });
    }
    let signed;
    try {
      signed = await signer.signOrder({
        method: "POST",
        path: ORDER_PATH2,
        body: proposal.orderBodyJson,
        proposal: {
          instrumentId: proposal.instrumentId,
          direction: proposal.direction,
          contracts: proposal.sz,
          entryPrice: proposal.px,
          markPrice: proposal.markPrice,
          stopLossPrice: proposal.slTriggerPx,
          takeProfitPrice: proposal.tpTriggerPx,
          clientOrderId: proposal.clientOrderId,
          attachAlgoClientOrderId: proposal.algoClientOrderId,
          marginMode: proposal.marginMode,
          orderType: proposal.orderType
        },
        authority: signerAuthority
      });
      if (!signed || signed.mode !== "demo" || signed.writeEnabled !== true || signed.method !== "POST" || signed.path !== ORDER_PATH2 || signed.body !== proposal.orderBodyJson || signed.headers?.["x-simulated-trading"] !== "1" || signed.headers?.["content-type"] !== "application/json" || !text2(signed.headers?.["OK-ACCESS-KEY"]) || !text2(signed.headers?.["OK-ACCESS-SIGN"]) || !text2(signed.headers?.["OK-ACCESS-TIMESTAMP"]) || !text2(signed.headers?.["OK-ACCESS-PASSPHRASE"])) {
        fail14("SIGNED_DEMO_REQUEST_INVARIANT_FAILED");
      }
    } catch {
      await ledger.recordSubmissionOutcome({ intentId, outcome: "UNKNOWN", now: clock() });
      return Object.freeze({ submitted: false, status: "LOCAL_SIGNING_FAILED_REQUIRES_READ_ONLY_RECONCILIATION", intentId });
    }
    const controller = new AbortController();
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("OKX_DEMO_ORDER_TIMEOUT"));
        }, timeoutMs);
      });
      const operation = (async () => {
        const response = await fetchImpl(API_BASE3 + ORDER_PATH2, {
          method: "POST",
          headers: signed.headers,
          body: signed.body,
          redirect: "error",
          signal: controller.signal
        });
        return await readJson(response);
      })();
      const body = await Promise.race([operation, timeout]);
      if (!body || typeof body.code !== "string" || !Array.isArray(body.data) || body.data.length !== 1) {
        fail14("OKX_DEMO_ORDER_RESPONSE_INVALID");
      }
      const result = body.data[0];
      if (body.code === "0" && result?.sCode === "0" && result.clOrdId === proposal.clientOrderId && text2(result.ordId)) {
        await ledger.recordSubmissionOutcome({
          intentId,
          outcome: "ACKNOWLEDGED",
          exchangeOrderId: result.ordId,
          now: clock()
        });
        return Object.freeze({ submitted: true, status: "ACKNOWLEDGED", intentId, exchangeOrderId: result.ordId });
      }
      if (body.code !== "0" || typeof result?.sCode === "string" && result.sCode !== "0") {
        await ledger.recordSubmissionOutcome({ intentId, outcome: "UNKNOWN", now: clock() });
        return Object.freeze({ submitted: false, status: "EXCHANGE_REJECTION_REQUIRES_READ_ONLY_RECONCILIATION", intentId });
      }
      fail14("OKX_DEMO_ORDER_RESPONSE_AMBIGUOUS");
    } catch {
      await ledger.recordSubmissionOutcome({
        intentId,
        outcome: "UNKNOWN",
        now: clock()
      });
      return Object.freeze({
        submitted: false,
        status: "UNKNOWN_REQUIRES_READ_ONLY_RECONCILIATION",
        intentId
      });
    } finally {
      clearTimeout(timer);
    }
  }
  __name(submitApprovedIntent, "submitApprovedIntent");
  return Object.freeze({ mode: "demo", writeEnabled: true, submitApprovedIntent });
}
__name(createOkxDemoExecutionClient, "createOkxDemoExecutionClient");

// src/okx-demo-order-reconciler.js
var ALLOWED5 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
var DECIMAL3 = /^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/;
function fail15(code) {
  throw new Error(code);
}
__name(fail15, "fail");
function parseDecimal(value, code = "INVALID_DECIMAL") {
  if (typeof value !== "string" || !DECIMAL3.test(value)) fail15(code);
  const [whole, fraction = ""] = value.split(".");
  return { units: BigInt(whole + fraction), scale: fraction.length };
}
__name(parseDecimal, "parseDecimal");
function compareDecimal2(a, b) {
  const x = parseDecimal(String(a)), y = parseDecimal(String(b)), scale = Math.max(x.scale, y.scale);
  const left = x.units * 10n ** BigInt(scale - x.scale);
  const right = y.units * 10n ** BigInt(scale - y.scale);
  return left < right ? -1 : left > right ? 1 : 0;
}
__name(compareDecimal2, "compareDecimal");
function subtractDecimal(a, b) {
  const x = parseDecimal(String(a)), y = parseDecimal(String(b)), scale = Math.max(x.scale, y.scale);
  const left = x.units * 10n ** BigInt(scale - x.scale);
  const right = y.units * 10n ** BigInt(scale - y.scale);
  if (left < right) fail15("FILLED_SIZE_EXCEEDS_ORDER_SIZE");
  const units = left - right, base = 10n ** BigInt(scale);
  const whole = units / base, fraction = (units % base).toString().padStart(scale, "0").replace(/0+$/, "");
  return fraction ? whole.toString() + "." + fraction : whole.toString();
}
__name(subtractDecimal, "subtractDecimal");
function moneyProduct(values) {
  const parts = values.map((value) => parseDecimal(String(value), "INVALID_NOTIONAL_COMPONENT"));
  const product = parts.reduce((total, part) => total * part.units, 1n);
  const scale = parts.reduce((total, part) => total + part.scale, 0);
  const targetScale = 8;
  let units;
  if (scale <= targetScale) units = product * 10n ** BigInt(targetScale - scale);
  else {
    const divisor = 10n ** BigInt(scale - targetScale);
    units = (product + divisor / 2n) / divisor;
  }
  if (units > BigInt(Number.MAX_SAFE_INTEGER)) fail15("NOTIONAL_OVERFLOW");
  return Number(units) / 1e8;
}
__name(moneyProduct, "moneyProduct");
function numericMoney(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) fail15("POSITION_NOTIONAL_INVALID");
  return Math.round(value * 1e8) / 1e8;
}
__name(numericMoney, "numericMoney");
function trusted2(result, source) {
  return result?.mode === "demo" && result.readOnly === true && result.source === source && Array.isArray(result.data);
}
__name(trusted2, "trusted");
function mapOrderState(state) {
  if (state === "live") return "ACKNOWLEDGED";
  if (state === "partially_filled") return "PARTIALLY_FILLED";
  if (state === "filled") return "FILLED";
  if (state === "canceled" || state === "mmp_canceled") return "CANCELED";
  if (state === "order_failed") return "REJECTED";
  fail15("UNKNOWN_EXCHANGE_ORDER_STATE");
}
__name(mapOrderState, "mapOrderState");
function protectionMatches(algo, proposal, positionContracts) {
  if (!algo || !["live", "effective"].includes(algo.state) || algo.instId !== proposal.instrumentId || algo.algoClOrdId !== proposal.algoClientOrderId || typeof algo.tpTriggerPx !== "string" || typeof algo.slTriggerPx !== "string" || !DECIMAL3.test(algo.tpTriggerPx) || !DECIMAL3.test(algo.slTriggerPx) || compareDecimal2(algo.tpTriggerPx, proposal.tpTriggerPx) !== 0 || compareDecimal2(algo.slTriggerPx, proposal.slTriggerPx) !== 0 || algo.tpTriggerPxType !== "mark" || algo.slTriggerPxType !== "mark" || algo.tpOrdPx !== "-1" || algo.slOrdPx !== "-1" || typeof algo.sz !== "string") return false;
  return compareDecimal2(algo.sz, positionContracts) === 0;
}
__name(protectionMatches, "protectionMatches");
function createOkxDemoOrderReconciler({
  mode,
  accountClient,
  getRiskState,
  ledger,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  maxSnapshotAgeMs = 5e3
} = {}) {
  if (mode !== "demo") fail15("DEMO_MODE_REQUIRED");
  if (!accountClient || !["getOrderByClientId", "getAlgoOrderByClientId", "getPositionsHistory"].every((k) => typeof accountClient[k] === "function") || typeof getRiskState !== "function" || !ledger || !["getIntent", "recordReconciliation", "freezeScope", "deferReconciliation"].every((k) => typeof ledger[k] === "function") || typeof clock !== "function" || !Number.isSafeInteger(maxSnapshotAgeMs) || maxSnapshotAgeMs < 1) {
    fail15("INVALID_DEMO_ORDER_RECONCILER");
  }
  async function reconcileIntent(intentId) {
    if (typeof intentId !== "string" || !intentId.trim()) fail15("INVALID_INTENT_ID");
    const intent = await ledger.getIntent(intentId);
    if (!intent || !intent.proposal) fail15("INTENT_NOT_FOUND");
    const proposal = intent.proposal;
    if (proposal.mode !== "demo" || proposal.product !== "SWAP" || !ALLOWED5.has(proposal.instrumentId) || typeof proposal.clientOrderId !== "string" || typeof proposal.algoClientOrderId !== "string" || !DECIMAL3.test(proposal.contractValue) || !DECIMAL3.test(proposal.sz) || !DECIMAL3.test(proposal.px)) {
      fail15("INVALID_STORED_DEMO_PROPOSAL");
    }
    try {
      const orderResult = await accountClient.getOrderByClientId(proposal.instrumentId, proposal.clientOrderId);
      if (!trusted2(orderResult, "OKX_DEMO_PRIVATE_REST")) fail15("UNTRUSTED_ORDER_LOOKUP");
      if (orderResult.data.length === 0) {
        await ledger.deferReconciliation({ intentId, reason: "ORDER_LOOKUP_NOT_FOUND", now: clock(), retryAfterMs: 15e3 });
        return Object.freeze({ status: "ORDER_NOT_FOUND_UNRESOLVED", intentId });
      }
      if (orderResult.data.length !== 1) fail15("AMBIGUOUS_ORDER_LOOKUP");
      const order = orderResult.data[0];
      const orderCreatedAt = Number(order.cTime), orderUpdatedAt = Number(order.uTime);
      if (!Number.isSafeInteger(orderCreatedAt) || !Number.isSafeInteger(orderUpdatedAt) || orderCreatedAt <= 0 || orderUpdatedAt < orderCreatedAt || orderUpdatedAt > clock()) fail15("ORDER_TIMESTAMPS_INVALID");
      if (order.instId !== proposal.instrumentId || order.clOrdId !== proposal.clientOrderId || order.side !== (proposal.direction === "long" ? "buy" : "sell") || order.tdMode !== "isolated" || order.ordType !== "limit" || compareDecimal2(order.sz, proposal.sz) !== 0 || compareDecimal2(order.px, proposal.px) !== 0 || order.attachAlgoClOrdId && order.attachAlgoClOrdId !== proposal.algoClientOrderId) {
        fail15("EXCHANGE_ORDER_DOES_NOT_MATCH_APPROVED_INTENT");
      }
      const state = mapOrderState(order.state);
      const filled = parseDecimal(order.accFillSz, "EXCHANGE_FILL_SIZE_INVALID");
      const total = parseDecimal(order.sz, "EXCHANGE_ORDER_SIZE_INVALID");
      if (filled.units * 10n ** BigInt(total.scale) > total.units * 10n ** BigInt(filled.scale)) {
        fail15("FILLED_SIZE_EXCEEDS_ORDER_SIZE");
      }
      const filledSize = order.accFillSz;
      const hasFills = compareDecimal2(filledSize, "0") > 0;
      let averagePrice = "0";
      if (hasFills) {
        if (typeof order.avgPx !== "string" || compareDecimal2(order.avgPx, "0") <= 0) fail15("EXCHANGE_AVERAGE_FILL_PRICE_INVALID");
        averagePrice = order.avgPx;
      }
      const cumulativeFilledNotionalUsdt = hasFills ? moneyProduct([filledSize, proposal.contractValue, averagePrice]) : 0;
      const terminal = ["FILLED", "CANCELED", "REJECTED"].includes(state);
      const remainingContracts = terminal ? "0" : subtractDecimal(order.sz, filledSize);
      const remainingOrderNotionalUsdt = terminal ? 0 : moneyProduct([remainingContracts, proposal.contractValue, proposal.px]);
      const algoResult = await accountClient.getAlgoOrderByClientId(proposal.algoClientOrderId);
      if (!trusted2(algoResult, "OKX_DEMO_PRIVATE_REST") || algoResult.data.length > 1) fail15("UNTRUSTED_ALGO_LOOKUP");
      const riskState = await getRiskState();
      const now = clock();
      if (!riskState || riskState.mode !== "demo" || riskState.readOnly !== true || riskState.source !== "OKX_DEMO_RECONCILIATION" || !Number.isSafeInteger(riskState.accountSnapshotTimestamp) || riskState.accountSnapshotTimestamp > now || now - riskState.accountSnapshotTimestamp > maxSnapshotAgeMs || !Array.isArray(riskState.openPositions) || !Array.isArray(riskState.positionRisk)) {
        fail15("FRESH_RECONCILED_POSITION_STATE_REQUIRED");
      }
      const matchingRisk = riskState.positionRisk.filter((p) => p.instrumentId === proposal.instrumentId);
      const matchingPositions = riskState.openPositions.filter((p) => p.instrumentId === proposal.instrumentId);
      if (matchingRisk.length > 1 || matchingPositions.length > 1) fail15("AMBIGUOUS_INSTRUMENT_POSITION");
      const positionRisk = matchingRisk[0] || null;
      const positionNotionalUsdt = matchingPositions.length ? numericMoney(matchingPositions[0].notionalUsdt) : 0;
      if (positionRisk && positionRisk.side !== proposal.direction) fail15("POSITION_SIDE_DOES_NOT_MATCH_ORDER");
      const positionContracts = positionRisk ? String(positionRisk.contracts) : "0";
      const snapshotIncludesOrderUpdate = riskState.accountSnapshotTimestamp >= orderUpdatedAt;
      let positionReconciled = snapshotIncludesOrderUpdate && (hasFills ? !!positionRisk && positionNotionalUsdt > 0 && compareDecimal2(positionContracts, "0") > 0 : !positionRisk && positionNotionalUsdt === 0);
      if (hasFills && !positionRisk && positionNotionalUsdt === 0 && terminal) {
        positionReconciled = false;
      }
      const reconciledFilledNotionalUsdt = positionReconciled ? cumulativeFilledNotionalUsdt : 0;
      const algo = algoResult.data[0] || null;
      const protectionVerified = hasFills && positionReconciled && protectionMatches(algo, proposal, positionContracts);
      const observation = {
        verified: true,
        state,
        clOrdId: proposal.clientOrderId,
        observedAt: now,
        exchangeOrderUpdatedAt: orderUpdatedAt,
        accountSnapshotAt: riskState.accountSnapshotTimestamp,
        filledSize,
        cumulativeFilledNotionalUsdt,
        remainingOrderNotionalUsdt,
        positionNotionalUsdt,
        reconciledFilledNotionalUsdt,
        positionReconciled,
        protectionVerified,
        parentTerminal: terminal
      };
      const recorded = await ledger.recordReconciliation({ intentId, observation, now });
      const attentionRequired = recorded?.scopeFrozen === true || ["PARTIALLY_FILLED_UNPROTECTED", "PROTECTION_FAILED"].includes(recorded?.state);
      return Object.freeze({ status: attentionRequired ? "ATTENTION_REQUIRED" : "RECONCILED", intentId, ...recorded });
    } catch (error) {
      await ledger.freezeScope({ intentId, reason: "RECONCILIATION_FAILED", now: clock() });
      const code = typeof error?.message === "string" && /^[A-Z0-9_]{1,64}$/.test(error.message) ? error.message : "RECONCILIATION_FAILED";
      return Object.freeze({ status: "ATTENTION_REQUIRED", intentId, scopeFrozen: true, reason: code });
    }
  }
  __name(reconcileIntent, "reconcileIntent");
  return Object.freeze({ mode: "demo", readOnly: true, reconcileIntent });
}
__name(createOkxDemoOrderReconciler, "createOkxDemoOrderReconciler");

// src/okx-demo-execution-http-handler.js
var JSON_HEADERS = Object.freeze({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "pragma": "no-cache",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
});
var MAX_BODY_BYTES = 8192;
var FINGERPRINT = /^[a-f0-9]{64}$/;
var PROPOSAL_KEYS = /* @__PURE__ */ new Set([
  "instrumentId",
  "direction",
  "contracts",
  "entryPrice",
  "stopLossPrice",
  "takeProfitPrice",
  "liquidationPrice",
  "leverage",
  "marginMode",
  "orderType"
]);
function json(status, payload) {
  return new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
}
__name(json, "json");
function fail16(code) {
  throw new Error(code);
}
__name(fail16, "fail");
async function readJson2(request) {
  const type = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(type)) fail16("JSON_CONTENT_TYPE_REQUIRED");
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) fail16("REQUEST_BODY_TOO_LARGE");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > MAX_BODY_BYTES) fail16("REQUEST_BODY_TOO_LARGE");
  let value;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail16("REQUEST_JSON_INVALID");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) fail16("REQUEST_JSON_OBJECT_REQUIRED");
  return value;
}
__name(readJson2, "readJson");
function exactKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}
__name(exactKeys, "exactKeys");
function cookieValue(request, name) {
  const header = request.headers.get("cookie") || "";
  if (header.length > 8192) return null;
  const matches = header.split(";").map((part) => part.trim()).filter((part) => part.startsWith(name + "="));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : null;
}
__name(cookieValue, "cookieValue");
function sameSecret(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
__name(sameSecret, "sameSecret");
function safeIntent(intent) {
  if (!intent) return null;
  return Object.freeze({
    intentId: intent.intent_id,
    state: intent.state,
    fingerprint: intent.fingerprint,
    proposal: intent.proposal,
    createdAt: intent.created_at,
    expiresAt: intent.expires_at,
    reviewer: intent.reviewer,
    approvedAt: intent.approved_at,
    rejectedAt: intent.rejected_at,
    exchangeOrderId: intent.exchange_order_id,
    filledSize: intent.filled_size,
    reservedNotionalUsdt: intent.reserved_notional_usdt,
    protectionStatus: intent.protection_status,
    lastReconciledAt: intent.last_reconciled_at
  });
}
__name(safeIntent, "safeIntent");
function createOkxDemoExecutionHttpHandler({
  enabled = false,
  orderWritesEnabled = false,
  coordinator,
  ledger,
  authenticateRequest,
  readAccount
} = {}) {
  if (typeof enabled !== "boolean" || typeof orderWritesEnabled !== "boolean" || !coordinator || !["propose", "approve", "reject", "submitApproved", "reconcile"].every((k) => typeof coordinator[k] === "function") || !ledger || typeof ledger.getIntent !== "function" || typeof ledger.getEvents !== "function" || typeof authenticateRequest !== "function") fail16("INVALID_DEMO_EXECUTION_HTTP_HANDLER");
  return /* @__PURE__ */ __name(async function handle(request) {
    if (enabled !== true) return json(404, { error: "NOT_FOUND" });
    if (!(request instanceof Request)) return json(400, { error: "REQUEST_REQUIRED" });
    const url = new URL(request.url);
    if (url.pathname === "/api/demo/execution/health" && request.method === "GET") {
      let principal2;
      try {
        principal2 = await authenticateRequest(request);
      } catch {
        return json(401, { error: "AUTHENTICATION_REQUIRED" });
      }
      return principal2 ? json(200, {
        mode: "demo",
        enabled: true,
        orderWritesEnabled,
        writeScope: "single-approved-swap-limit",
        ...principal2.authMethod === "cloudflare_access" ? { csrfToken: principal2.csrfToken } : {}
      }) : json(401, { error: "AUTHENTICATION_REQUIRED" });
    }
    if (!url.pathname.startsWith("/api/demo/execution/")) return json(404, { error: "NOT_FOUND" });
    if (!["GET", "POST"].includes(request.method)) return json(405, { error: "METHOD_NOT_ALLOWED" });
    if (request.method === "POST" && request.headers.get("Origin") !== url.origin) return json(403, { error: "SAME_ORIGIN_REQUIRED" });
    let principal;
    try {
      principal = await authenticateRequest(request);
    } catch {
      return json(401, { error: "AUTHENTICATION_REQUIRED" });
    }
    if (!principal || typeof principal.subject !== "string" || !principal.subject.trim() || !Array.isArray(principal.roles) || !principal.roles.includes("reviewer") || typeof principal.sessionSecret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(principal.sessionSecret)) {
      return json(401, { error: "AUTHENTICATION_REQUIRED" });
    }
    if (request.method === "POST") {
      const csrfHeader = request.headers.get("x-csrf-token") || "";
      if (principal.authMethod === "cloudflare_access") {
        if (!/^[a-f0-9]{64}$/.test(csrfHeader) || !sameSecret(csrfHeader, principal.csrfToken)) {
          return json(403, { error: "CSRF_VALIDATION_REQUIRED" });
        }
      } else {
        const csrfCookie = cookieValue(request, "__Host-okx_reviewer_csrf");
        if (!/^[a-f0-9]{64}$/.test(csrfCookie || "") || !sameSecret(csrfCookie, csrfHeader) || !sameSecret(csrfCookie, principal.csrfToken)) {
          return json(403, { error: "CSRF_VALIDATION_REQUIRED" });
        }
      }
    }
    try {
      if (request.method === "POST" && url.pathname === "/api/demo/execution/proposals") {
        const body2 = await readJson2(request);
        if (!exactKeys(body2, /* @__PURE__ */ new Set(["proposal"])) || !body2.proposal || typeof body2.proposal !== "object" || Array.isArray(body2.proposal) || !exactKeys(body2.proposal, PROPOSAL_KEYS)) return json(400, { error: "PROPOSAL_FIELDS_INVALID" });
        const result = await coordinator.propose({ proposal: body2.proposal });
        return json(result?.created === true ? 201 : 422, result);
      }
      if (request.method === "GET" && url.pathname === "/api/demo/execution/account") {
        if (typeof readAccount !== "function") return json(503, { error: "READ_ONLY_ACCOUNT_UNAVAILABLE" });
        const snapshot = await readAccount();
        return json(200, { mode: "demo", readOnly: true, account: snapshot });
      }
      const intentMatch = url.pathname.match(/^\/api\/demo\/execution\/intents\/([A-Za-z0-9_-]{1,128})(?:\/(approve|reject|submit|reconcile))?$/);
      if (!intentMatch) return json(404, { error: "NOT_FOUND" });
      const intentId = intentMatch[1], action = intentMatch[2] || null;
      if (request.method === "GET" && !action) {
        const intent = await ledger.getIntent(intentId);
        if (!intent) return json(404, { error: "INTENT_NOT_FOUND" });
        const events = await ledger.getEvents(intentId);
        return json(200, { intent: safeIntent(intent), events });
      }
      if (request.method !== "POST" || !action) return json(405, { error: "METHOD_NOT_ALLOWED" });
      const body = await readJson2(request);
      if (action === "approve" || action === "reject") {
        if (!exactKeys(body, /* @__PURE__ */ new Set(["fingerprint", "confirmationPhrase"])) || !FINGERPRINT.test(body.fingerprint || "") || typeof body.confirmationPhrase !== "string" || body.confirmationPhrase !== (action === "approve" ? "APPROVE " : "REJECT ") + intentId) {
          return json(400, { error: "HUMAN_CONFIRMATION_INVALID" });
        }
        const input = { request, intentId, fingerprint: body.fingerprint, confirmationPhrase: body.confirmationPhrase };
        const result = action === "approve" ? await coordinator.approve(input) : await coordinator.reject(input);
        const ok = action === "approve" ? result?.approved === true : result?.rejected === true;
        return json(ok ? 200 : 409, result);
      }
      if (action === "submit") {
        if (!orderWritesEnabled) return json(423, { error: "ORDER_WRITES_DISABLED" });
        if (!exactKeys(body, /* @__PURE__ */ new Set(["fingerprint"])) || !FINGERPRINT.test(body.fingerprint || "")) {
          return json(400, { error: "SUBMISSION_FINGERPRINT_INVALID" });
        }
        const result = await coordinator.submitApproved({ intentId, fingerprint: body.fingerprint });
        return json(result?.submitted === true ? 202 : 409, result);
      }
      if (action === "reconcile") {
        if (Object.keys(body).length !== 0) return json(400, { error: "RECONCILIATION_BODY_MUST_BE_EMPTY" });
        const result = await coordinator.reconcile(intentId);
        return json(200, result);
      }
      return json(404, { error: "NOT_FOUND" });
    } catch (error) {
      const code = typeof error?.message === "string" && /^[A-Z0-9_]{1,96}$/.test(error.message) ? error.message : "DEMO_EXECUTION_REQUEST_FAILED";
      const clientError = (/* @__PURE__ */ new Set([
        "JSON_CONTENT_TYPE_REQUIRED",
        "REQUEST_BODY_TOO_LARGE",
        "REQUEST_JSON_INVALID",
        "REQUEST_JSON_OBJECT_REQUIRED",
        "INVALID_PROPOSAL",
        "PROPOSAL_FIELDS_INVALID",
        "HUMAN_CONFIRMATION_INVALID",
        "SUBMISSION_FINGERPRINT_INVALID",
        "RECONCILIATION_BODY_MUST_BE_EMPTY"
      ])).has(code);
      return json(clientError ? 400 : 409, { error: code });
    }
  }, "handle");
}
__name(createOkxDemoExecutionHttpHandler, "createOkxDemoExecutionHttpHandler");

// src/google-reviewer-oauth-pkce.js
var GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
var DEFAULT_TIMEOUT_MS = 8e3;
var DEFAULT_MAX_RESPONSE_BYTES = 16 * 1024;
function fail17(code) {
  throw new Error(code);
}
__name(fail17, "fail");
function cancelQuietly(target) {
  try {
    const pending = target?.cancel?.();
    if (pending && typeof pending.then === "function") void pending.catch(() => {
    });
  } catch {
  }
}
__name(cancelQuietly, "cancelQuietly");
function encodeBase64Url(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const hasB = index + 1 < bytes.length;
    const hasC = index + 2 < bytes.length;
    const b = hasB ? bytes[index + 1] : 0;
    const c = hasC ? bytes[index + 2] : 0;
    output += alphabet[a >> 2];
    output += alphabet[(a & 3) << 4 | b >> 4];
    if (hasB) output += alphabet[(b & 15) << 2 | c >> 6];
    if (hasC) output += alphabet[c & 63];
  }
  return output;
}
__name(encodeBase64Url, "encodeBase64Url");
function secureRandomBytes(cryptoProvider, length = 32) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function" || !cryptoProvider.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    fail17("CRYPTO_UNAVAILABLE");
  }
  try {
    return cryptoProvider.getRandomValues(new Uint8Array(length));
  } catch {
    fail17("CRYPTO_UNAVAILABLE");
  }
}
__name(secureRandomBytes, "secureRandomBytes");
async function createS256Challenge(verifier, cryptoProvider = globalThis.crypto) {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    fail17("INVALID_PKCE_VERIFIER");
  }
  try {
    const digest = await cryptoProvider.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(verifier)
    );
    return encodeBase64Url(new Uint8Array(digest));
  } catch {
    fail17("CRYPTO_UNAVAILABLE");
  }
}
__name(createS256Challenge, "createS256Challenge");
async function createPkceTransaction({ cryptoProvider = globalThis.crypto } = {}) {
  const state = encodeBase64Url(secureRandomBytes(cryptoProvider));
  const nonce = encodeBase64Url(secureRandomBytes(cryptoProvider));
  const verifier = encodeBase64Url(secureRandomBytes(cryptoProvider));
  const challenge = await createS256Challenge(verifier, cryptoProvider);
  return Object.freeze({ state, nonce, verifier, challenge, challengeMethod: "S256" });
}
__name(createPkceTransaction, "createPkceTransaction");
async function readBoundedBody(response, maxBytes, signal) {
  if (!response.body || typeof response.body.getReader !== "function") {
    fail17("GOOGLE_TOKEN_EXCHANGE_FAILED");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  const cancelOnAbort = /* @__PURE__ */ __name(() => cancelQuietly(reader), "cancelOnAbort");
  if (signal) {
    if (signal.aborted) cancelOnAbort();
    else signal.addEventListener("abort", cancelOnAbort, { once: true });
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
        }
        fail17("GOOGLE_TOKEN_EXCHANGE_FAILED");
      }
      chunks.push(value);
    }
  } finally {
    if (signal) signal.removeEventListener("abort", cancelOnAbort);
    try {
      reader.releaseLock();
    } catch {
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    fail17("GOOGLE_TOKEN_EXCHANGE_FAILED");
  }
}
__name(readBoundedBody, "readBoundedBody");
async function exchangeGoogleAuthorizationCode({
  code,
  verifier,
  redirectUri,
  clientId,
  clientSecret,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  if (typeof code !== "string" || !code.trim() || code.length > 4096 || typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || typeof redirectUri !== "string" || redirectUri.length > 2048 || !redirectUri.startsWith("https://") || typeof clientId !== "string" || !clientId.trim() || clientId.length > 512 || typeof clientSecret !== "string" || !clientSecret || clientSecret.length > 1024 || typeof fetchImpl !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 15e3 || !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 32 || maxResponseBytes > 32 * 1024 || typeof AbortController !== "function") {
    fail17("INVALID_GOOGLE_TOKEN_EXCHANGE_INPUT");
  }
  const controller = new AbortController();
  let timer;
  try {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret
    }).toString();
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("timeout"));
      }, timeoutMs);
    });
    const exchange = (async () => {
      const response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
        signal: controller.signal
      });
      if (!response || response.status !== 200 || response.redirected === true || typeof response.headers?.get !== "function" || !/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get("content-type") || "")) {
        cancelQuietly(response?.body);
        fail17("GOOGLE_TOKEN_EXCHANGE_FAILED");
      }
      const text5 = await readBoundedBody(response, maxResponseBytes, controller.signal);
      let parsed;
      try {
        parsed = JSON.parse(text5);
      } catch {
        fail17("GOOGLE_TOKEN_EXCHANGE_FAILED");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || typeof parsed.id_token !== "string" || !parsed.id_token || parsed.id_token.length > 8192) {
        fail17("GOOGLE_TOKEN_EXCHANGE_FAILED");
      }
      return parsed;
    })();
    const result = await Promise.race([exchange, timeout]);
    return result;
  } catch {
    fail17("GOOGLE_TOKEN_EXCHANGE_FAILED");
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
__name(exchangeGoogleAuthorizationCode, "exchangeGoogleAuthorizationCode");

// src/google-reviewer-oauth-handler.js
var TX_COOKIE = "__Host-okx_oauth_tx";
var SESSION_COOKIE = "__Host-okx_reviewer_session";
var CSRF_COOKIE = "__Host-okx_reviewer_csrf";
var AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
var SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1e3;
var SESSION_IDLE_MS = 30 * 60 * 1e3;
var TRANSACTION_TTL_MS = 5 * 60 * 1e3;
var RESPONSE_HEADERS = Object.freeze({
  "cache-control": "no-store, max-age=0",
  "pragma": "no-cache",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
});
function fail18(code) {
  throw new Error(code);
}
__name(fail18, "fail");
function base64Url(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index], hasB = index + 1 < bytes.length, hasC = index + 2 < bytes.length;
    const b = hasB ? bytes[index + 1] : 0, c = hasC ? bytes[index + 2] : 0;
    output += alphabet[a >> 2] + alphabet[(a & 3) << 4 | b >> 4];
    if (hasB) output += alphabet[(b & 15) << 2 | c >> 6];
    if (hasC) output += alphabet[c & 63];
  }
  return output;
}
__name(base64Url, "base64Url");
function randomSecret(cryptoProvider) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") fail18("CRYPTO_UNAVAILABLE");
  try {
    return base64Url(cryptoProvider.getRandomValues(new Uint8Array(32)));
  } catch {
    fail18("CRYPTO_UNAVAILABLE");
  }
}
__name(randomSecret, "randomSecret");
async function hashHex(cryptoProvider, purpose, value) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function" || typeof purpose !== "string" || typeof value !== "string") fail18("CRYPTO_UNAVAILABLE");
  try {
    const bytes = new Uint8Array(await cryptoProvider.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(purpose + ":v1:" + value)
    ));
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    fail18("CRYPTO_UNAVAILABLE");
  }
}
__name(hashHex, "hashHex");
function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  if (header.length > 8192) return null;
  const matches = header.split(";").map((part) => part.trim()).filter((part) => part.startsWith(name + "="));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
__name(readCookie, "readCookie");
function sameSecret2(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
__name(sameSecret2, "sameSecret");
function clearCookie(name, sameSite, httpOnly = true) {
  return name + "=; Path=/; Max-Age=0; Secure" + (httpOnly ? "; HttpOnly" : "") + (sameSite ? "; SameSite=" + sameSite : "");
}
__name(clearCookie, "clearCookie");
function json2(status, error, extraHeaders = {}) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { ...RESPONSE_HEADERS, "content-type": "application/json; charset=utf-8", ...extraHeaders }
  });
}
__name(json2, "json");
function redirect(location, cookies = []) {
  const headers = new Headers({ ...RESPONSE_HEADERS, location });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}
__name(redirect, "redirect");
function empty(status, cookies = []) {
  const headers = new Headers(RESPONSE_HEADERS);
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status, headers });
}
__name(empty, "empty");
function configuredOrigin(value) {
  if (typeof value !== "string" || value.length > 512) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.origin !== value || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}
__name(configuredOrigin, "configuredOrigin");
function originAllowed(request, origin) {
  const url = new URL(request.url);
  const suppliedOrigin = request.headers.get("origin");
  return url.origin === origin && (suppliedOrigin === null || suppliedOrigin === origin);
}
__name(originAllowed, "originAllowed");
function validClientId(value) {
  return typeof value === "string" && value.trim() === value && value.length >= 10 && value.length <= 512;
}
__name(validClientId, "validClientId");
async function admissionBucket(request, cryptoProvider, clientSecret) {
  const address = request.headers.get("cf-connecting-ip");
  if (typeof address !== "string" || !address || address.length > 128 || /[\\r\\n]/.test(address)) return null;
  try {
    const key = await cryptoProvider.subtle.importKey(
      "raw",
      new TextEncoder().encode(clientSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const digest = new Uint8Array(await cryptoProvider.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode("okx-google-oauth-admission:v1:" + address)
    ));
    return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}
__name(admissionBucket, "admissionBucket");
function createGoogleReviewerOAuthHandler({
  env,
  executionLedger,
  authenticateGoogle,
  fetchImpl = globalThis.fetch,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  const origin = configuredOrigin(env?.OKX_DEMO_PREVIEW_ORIGIN);
  const clientId = env?.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = env?.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!executionLedger || ![
    "createOAuthTransaction",
    "consumeOAuthTransaction",
    "createReviewerSession",
    "resolveReviewerSession",
    "revokeReviewerSession",
    "admitOAuthStart"
  ].every((key) => typeof executionLedger[key] === "function") || typeof authenticateGoogle !== "function" || typeof fetchImpl !== "function" || !cryptoProvider?.subtle || typeof clock !== "function") {
    fail18("GOOGLE_REVIEWER_OAUTH_CONFIGURATION_INVALID");
  }
  const callbackUri = origin ? origin + "/auth/google/callback" : null;
  async function start(request) {
    if (!origin || !validClientId(clientId) || typeof clientSecret !== "string" || !clientSecret || clientSecret.length > 1024) return json2(503, "OAUTH_UNAVAILABLE");
    if (!originAllowed(request, origin)) return json2(403, "OAUTH_ORIGIN_INVALID");
    const url = new URL(request.url);
    if (url.search || url.hash) return json2(400, "OAUTH_REQUEST_INVALID");
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) return json2(503, "OAUTH_UNAVAILABLE");
    try {
      const bucket = await admissionBucket(request, cryptoProvider, clientSecret);
      if (!bucket) return json2(503, "OAUTH_UNAVAILABLE");
      const admission = await executionLedger.admitOAuthStart({ now, bucket });
      if (!admission?.allowed) {
        const retryAfter = Number.isSafeInteger(admission?.retryAt) ? Math.max(1, Math.ceil((admission.retryAt - now) / 1e3)) : 600;
        return json2(429, "OAUTH_RATE_LIMITED", { "retry-after": String(retryAfter) });
      }
      const pkce = await createPkceTransaction({ cryptoProvider });
      const transactionCookie = randomSecret(cryptoProvider);
      const stateHash = await hashHex(cryptoProvider, "okx-google-oauth-state", pkce.state);
      const cookieHash = await hashHex(cryptoProvider, "okx-google-oauth-cookie", transactionCookie);
      await executionLedger.createOAuthTransaction({
        stateHash,
        cookieHash,
        nonce: pkce.nonce,
        codeVerifier: pkce.verifier,
        redirectUri: callbackUri,
        now,
        expiresAt: now + TRANSACTION_TTL_MS
      });
      const authorizationUrl = new URL(AUTHORIZATION_ENDPOINT);
      authorizationUrl.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: callbackUri,
        response_type: "code",
        scope: "openid email",
        state: pkce.state,
        nonce: pkce.nonce,
        code_challenge: pkce.challenge,
        code_challenge_method: "S256",
        prompt: "select_account"
      }).toString();
      return redirect(authorizationUrl.toString(), [
        TX_COOKIE + "=" + transactionCookie + "; Path=/; Max-Age=300; Secure; HttpOnly; SameSite=Lax"
      ]);
    } catch {
      return json2(503, "OAUTH_UNAVAILABLE");
    }
  }
  __name(start, "start");
  async function callback(request) {
    if (!origin || !validClientId(clientId) || typeof clientSecret !== "string" || !clientSecret || clientSecret.length > 1024) return json2(503, "OAUTH_UNAVAILABLE");
    if (!originAllowed(request, origin)) return json2(403, "OAUTH_ORIGIN_INVALID");
    const url = new URL(request.url);
    const codes = url.searchParams.getAll("code");
    const states = url.searchParams.getAll("state");
    if (codes.length !== 1 || states.length !== 1 || !codes[0] || codes[0].length > 4096 || !/^[A-Za-z0-9_-]{43}$/.test(states[0])) {
      return json2(400, "OAUTH_CALLBACK_INVALID");
    }
    const transactionCookie = readCookie(request, TX_COOKIE);
    if (!transactionCookie) return json2(400, "OAUTH_TRANSACTION_REQUIRED");
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) return json2(503, "OAUTH_UNAVAILABLE");
    try {
      const stateHash = await hashHex(cryptoProvider, "okx-google-oauth-state", states[0]);
      const cookieHash = await hashHex(cryptoProvider, "okx-google-oauth-cookie", transactionCookie);
      const transaction = await executionLedger.consumeOAuthTransaction({ stateHash, cookieHash, now });
      if (!transaction || transaction.redirectUri !== callbackUri || typeof transaction.nonce !== "string" || typeof transaction.codeVerifier !== "string") {
        return json2(400, "OAUTH_TRANSACTION_INVALID");
      }
      const tokenResponse = await exchangeGoogleAuthorizationCode({
        code: codes[0],
        verifier: transaction.codeVerifier,
        redirectUri: callbackUri,
        clientId,
        clientSecret,
        fetchImpl
      });
      const idTokenRequest = new Request("https://internal.invalid/google-reviewer-callback", {
        headers: { authorization: "Bearer " + tokenResponse.id_token }
      });
      const principal = await authenticateGoogle(idTokenRequest, { expectedNonce: transaction.nonce });
      if (!principal || typeof principal.subject !== "string" || !principal.subject.trim() || !Array.isArray(principal.roles) || !principal.roles.includes("reviewer")) {
        return json2(401, "GOOGLE_REVIEWER_AUTHENTICATION_REQUIRED");
      }
      const sessionSecret = randomSecret(cryptoProvider);
      const sessionHash = await hashHex(cryptoProvider, "okx-google-reviewer-session", sessionSecret);
      const csrfToken = await hashHex(cryptoProvider, "okx-google-reviewer-csrf", sessionSecret);
      const absoluteExpiresAt = now + SESSION_ABSOLUTE_MS;
      const idleExpiresAt = now + SESSION_IDLE_MS;
      await executionLedger.createReviewerSession({
        sessionHash,
        subject: principal.subject,
        createdAt: now,
        now,
        absoluteExpiresAt,
        idleExpiresAt
      });
      return redirect(origin + "/", [
        SESSION_COOKIE + "=" + sessionSecret + "; Path=/; Max-Age=43200; Secure; HttpOnly; SameSite=Lax",
        CSRF_COOKIE + "=" + csrfToken + "; Path=/; Max-Age=43200; Secure; SameSite=Strict",
        clearCookie(TX_COOKIE, "Lax")
      ]);
    } catch {
      return json2(401, "GOOGLE_REVIEWER_AUTHENTICATION_REQUIRED");
    }
  }
  __name(callback, "callback");
  async function logout(request) {
    if (!origin) return json2(503, "OAUTH_UNAVAILABLE");
    if (request.headers.get("origin") !== origin || !originAllowed(request, origin)) {
      return json2(403, "SAME_ORIGIN_REQUIRED");
    }
    if (new URL(request.url).search || new URL(request.url).hash) return json2(400, "LOGOUT_REQUEST_INVALID");
    if (request.body !== null) return json2(400, "LOGOUT_BODY_INVALID");
    const sessionSecret = readCookie(request, SESSION_COOKIE);
    if (!sessionSecret) {
      return empty(204, [clearCookie(SESSION_COOKIE, "Lax"), clearCookie(CSRF_COOKIE, "Strict", false)]);
    }
    const cookieHeader = request.headers.get("cookie") || "";
    const csrfMatches = cookieHeader.length <= 8192 ? cookieHeader.split(";").map((part) => part.trim()).filter((part) => part.startsWith(CSRF_COOKIE + "=")) : [];
    const csrfCookie = csrfMatches.length === 1 ? csrfMatches[0].slice(CSRF_COOKIE.length + 1) : "";
    const csrfHeader = request.headers.get("x-csrf-token") || "";
    const expectedCsrf = await hashHex(cryptoProvider, "okx-google-reviewer-csrf", sessionSecret);
    if (!/^[a-f0-9]{64}$/.test(csrfCookie) || !sameSecret2(csrfCookie, csrfHeader) || !sameSecret2(csrfCookie, expectedCsrf)) return json2(403, "CSRF_VALIDATION_REQUIRED");
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) return json2(503, "OAUTH_UNAVAILABLE");
    try {
      const sessionHash = await hashHex(cryptoProvider, "okx-google-reviewer-session", sessionSecret);
      await executionLedger.revokeReviewerSession({ sessionHash, now });
      return empty(204, [clearCookie(SESSION_COOKIE, "Lax"), clearCookie(CSRF_COOKIE, "Strict")]);
    } catch {
      return json2(503, "OAUTH_UNAVAILABLE");
    }
  }
  __name(logout, "logout");
  return /* @__PURE__ */ __name(async function handleGoogleReviewerOAuth(request) {
    if (!(request instanceof Request)) return null;
    const url = new URL(request.url);
    if (url.pathname === "/auth/google/start" && request.method === "GET") return start(request);
    if (url.pathname === "/auth/google/callback" && request.method === "GET") return callback(request);
    if (url.pathname === "/auth/logout" && request.method === "POST") return logout(request);
    return null;
  }, "handleGoogleReviewerOAuth");
}
__name(createGoogleReviewerOAuthHandler, "createGoogleReviewerOAuthHandler");

// src/google-reviewer-session-authenticator.js
var SESSION_COOKIE2 = "__Host-okx_reviewer_session";
var SESSION_IDLE_MS2 = 30 * 60 * 1e3;
function readSessionSecret(request) {
  const header = request?.headers?.get?.("cookie") || "";
  if (header.length > 8192) return null;
  const matches = header.split(";").map((part) => part.trim()).filter((part) => part.startsWith(SESSION_COOKIE2 + "="));
  if (matches.length !== 1) return null;
  const secret = matches[0].slice(SESSION_COOKIE2.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(secret) ? secret : null;
}
__name(readSessionSecret, "readSessionSecret");
async function hashHex2(cryptoProvider, purpose, value) {
  const digest = await cryptoProvider.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(purpose + ":v1:" + value)
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
__name(hashHex2, "hashHex");
function createGoogleReviewerSessionAuthenticator({
  executionLedger,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  if (!executionLedger || typeof executionLedger.resolveReviewerSession !== "function" || typeof executionLedger.touchReviewerSession !== "function" || !cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function" || typeof clock !== "function") {
    throw new Error("GOOGLE_REVIEWER_SESSION_CONFIGURATION_INVALID");
  }
  return /* @__PURE__ */ __name(async function authenticateGoogleReviewerSession(request) {
    const sessionSecret = readSessionSecret(request);
    if (!sessionSecret) return null;
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) return null;
    try {
      const sessionHash = await hashHex2(cryptoProvider, "okx-google-reviewer-session", sessionSecret);
      const session = await executionLedger.resolveReviewerSession({ sessionHash, now });
      if (!session || typeof session.subject !== "string" || !session.subject.trim() || !Number.isSafeInteger(session.absoluteExpiresAt) || now >= session.absoluteExpiresAt || !Number.isSafeInteger(session.idleExpiresAt) || now >= session.idleExpiresAt) return null;
      const touched = await executionLedger.touchReviewerSession({ sessionHash });
      if (!touched || touched.subject !== session.subject || !Number.isSafeInteger(touched.absoluteExpiresAt) || now >= touched.absoluteExpiresAt || !Number.isSafeInteger(touched.idleExpiresAt) || now >= touched.idleExpiresAt) return null;
      const csrfToken = await hashHex2(cryptoProvider, "okx-google-reviewer-csrf", sessionSecret);
      return Object.freeze({
        subject: session.subject,
        roles: Object.freeze(["reviewer"]),
        sessionSecret,
        csrfToken
      });
    } catch {
      return null;
    }
  }, "authenticateGoogleReviewerSession");
}
__name(createGoogleReviewerSessionAuthenticator, "createGoogleReviewerSessionAuthenticator");

// src/cloudflare-access-reviewer-authenticator.js
var SUBJECT = "cloudflare-access-owner";
var SESSION_ABSOLUTE_MS2 = 12 * 60 * 60 * 1e3;
var SESSION_IDLE_MS3 = 30 * 60 * 1e3;
function fail19(code) {
  throw new Error(code);
}
__name(fail19, "fail");
function base64Url2(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], hasB = i + 1 < bytes.length, hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0, c = hasC ? bytes[i + 2] : 0;
    out += alphabet[a >> 2] + alphabet[(a & 3) << 4 | b >> 4];
    if (hasB) out += alphabet[(b & 15) << 2 | c >> 6];
    if (hasC) out += alphabet[c & 63];
  }
  return out;
}
__name(base64Url2, "base64Url");
async function digestHex(cryptoProvider, value) {
  const bytes = new Uint8Array(await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
__name(digestHex, "digestHex");
async function sessionSecretForAssertion(cryptoProvider, assertion) {
  const digest = new Uint8Array(await cryptoProvider.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("okx-cloudflare-access-reviewer:v1:" + assertion)
  ));
  return base64Url2(digest);
}
__name(sessionSecretForAssertion, "sessionSecretForAssertion");
var normalizeEmail = /* @__PURE__ */ __name((value) => typeof value === "string" ? value.trim().toLowerCase() : "", "normalizeEmail");
function createCloudflareAccessReviewerAuthenticator({
  executionLedger,
  identity,
  expectedEmail,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  subject = SUBJECT
} = {}) {
  const ownerEmail = normalizeEmail(expectedEmail);
  if (!executionLedger || typeof executionLedger.createReviewerSession !== "function" || typeof executionLedger.resolveReviewerSession !== "function" || typeof executionLedger.touchReviewerSession !== "function" || !ownerEmail || ownerEmail.length > 254 || normalizeEmail(identity?.email) !== ownerEmail || !cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function" || typeof clock !== "function" || typeof subject !== "string" || !subject.trim() || subject.length > 256) {
    fail19("CLOUDFLARE_ACCESS_REVIEWER_CONFIGURATION_INVALID");
  }
  let cached = null;
  return /* @__PURE__ */ __name(async function authenticateCloudflareAccessReviewer(request) {
    if (cached) return cached;
    cached = (async () => {
      const assertion = request?.headers?.get?.("Cf-Access-Jwt-Assertion");
      if (typeof assertion !== "string" || assertion.length < 64 || assertion.length > 16384) return null;
      const now = clock();
      if (!Number.isSafeInteger(now) || now <= 0) return null;
      try {
        const sessionSecret = await sessionSecretForAssertion(cryptoProvider, assertion);
        const sessionHash = await digestHex(cryptoProvider, "okx-google-reviewer-session:v1:" + sessionSecret);
        const session = await executionLedger.resolveReviewerSession({ sessionHash, now });
        if (session && session.subject === subject && now < session.absoluteExpiresAt && now < session.idleExpiresAt) {
          const touched = await executionLedger.touchReviewerSession({ sessionHash });
          if (!touched || touched.subject !== subject) return null;
        } else {
          await executionLedger.createReviewerSession({
            sessionHash,
            subject,
            createdAt: now,
            now,
            absoluteExpiresAt: now + SESSION_ABSOLUTE_MS2,
            idleExpiresAt: now + SESSION_IDLE_MS3
          });
        }
        const csrfToken = await digestHex(cryptoProvider, "okx-google-reviewer-csrf:v1:" + sessionSecret);
        return Object.freeze({
          subject,
          roles: Object.freeze(["reviewer"]),
          sessionSecret,
          csrfToken,
          authMethod: "cloudflare_access"
        });
      } catch {
        return null;
      }
    })();
    return cached;
  }, "authenticateCloudflareAccessReviewer");
}
__name(createCloudflareAccessReviewerAuthenticator, "createCloudflareAccessReviewerAuthenticator");

// src/okx-demo-execution-ledger-binding.js
function fail20(code) {
  throw new Error(code);
}
__name(fail20, "fail");
var validScope = /* @__PURE__ */ __name((value) => typeof value === "string" && value.trim().length > 0 && value.length <= 128, "validScope");
function okxDemoExecutionObjectName(scopeId) {
  if (!validScope(scopeId)) fail20("INVALID_EXECUTION_SCOPE");
  return "okx-demo-execution-v1:" + scopeId;
}
__name(okxDemoExecutionObjectName, "okxDemoExecutionObjectName");
function getOkxDemoExecutionLedgerStub(env) {
  const scopeId = env?.OKX_DEMO_EXECUTION_SCOPE_ID;
  const namespace = env?.OKX_DEMO_EXECUTION_LEDGER;
  if (!validScope(scopeId) || !namespace || typeof namespace.idFromName !== "function" || typeof namespace.get !== "function") {
    fail20("EXECUTION_LEDGER_BINDING_REQUIRED");
  }
  return namespace.get(namespace.idFromName(okxDemoExecutionObjectName(scopeId)));
}
__name(getOkxDemoExecutionLedgerStub, "getOkxDemoExecutionLedgerStub");

// src/okx-demo-history-paginator.js
async function collectOkxDemoHistoryPages({
  fetchPage,
  instId,
  after,
  limit = 100,
  maxPages = 10
} = {}) {
  if (typeof fetchPage !== "function") throw new Error("HISTORY_FETCH_PAGE_REQUIRED");
  if (!["BTC-USDT-SWAP", "ETH-USDT-SWAP"].includes(instId)) throw new Error("INSTRUMENT_NOT_ALLOWED");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("INVALID_HISTORY_LIMIT");
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > 100) throw new Error("INVALID_HISTORY_MAX_PAGES");
  if (after !== void 0 && (typeof after !== "string" || !/^\d{1,24}$/.test(after))) {
    throw new Error("INVALID_HISTORY_CURSOR");
  }
  let cursor = after;
  let previousOldest;
  const seen = /* @__PURE__ */ new Set();
  const records = [];
  let pagesFetched = 0;
  let complete = false;
  while (pagesFetched < maxPages) {
    const page = await fetchPage({ instId, after: cursor, limit });
    pagesFetched += 1;
    if (!Array.isArray(page) || page.length > limit) throw new Error("INVALID_HISTORY_PAGE");
    if (page.length === 0) {
      complete = true;
      break;
    }
    let pageOldest;
    let previousId;
    for (const row of page) {
      if (!row || row.instId !== instId || typeof row.billId !== "string" || !/^\d{1,24}$/.test(row.billId)) {
        throw new Error("INVALID_HISTORY_PAGE_RECORD");
      }
      const id = BigInt(row.billId);
      if (previousId !== void 0 && id >= previousId) throw new Error("HISTORY_PAGE_NOT_NEWEST_FIRST");
      previousId = id;
      const key = row.billId;
      if (seen.has(key)) throw new Error("HISTORY_PAGINATION_DUPLICATE_BILL");
      if (previousOldest !== void 0 && id >= BigInt(previousOldest)) throw new Error("HISTORY_CURSOR_DID_NOT_ADVANCE");
      seen.add(key);
      pageOldest = row.billId;
    }
    if (previousOldest !== void 0 && BigInt(pageOldest) >= BigInt(previousOldest)) {
      throw new Error("HISTORY_CURSOR_DID_NOT_ADVANCE");
    }
    records.push(...page);
    previousOldest = pageOldest;
    cursor = pageOldest;
    if (page.length < limit) {
      complete = true;
      break;
    }
  }
  return Object.freeze({
    instId,
    records: Object.freeze(records),
    pagesFetched,
    complete,
    nextAfter: complete ? null : cursor,
    oldestBillId: previousOldest ?? null,
    newestBillId: records[0]?.billId ?? null
  });
}
__name(collectOkxDemoHistoryPages, "collectOkxDemoHistoryPages");

// src/okx-demo-pnl-normalizer.js
var ALLOWED_INSTRUMENTS4 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
var SOURCE2 = "OKX_DEMO_PRIVATE_REST";
function fail21(code) {
  throw new Error(code);
}
__name(fail21, "fail");
function finiteDecimal(value, code) {
  if (typeof value !== "string" || !value.trim()) fail21(code);
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) fail21(code);
  return parsed;
}
__name(finiteDecimal, "finiteDecimal");
function timestamp(value, code) {
  if (typeof value !== "string" || !/^\d{13}$/.test(value)) fail21(code);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) fail21(code);
  return parsed;
}
__name(timestamp, "timestamp");
function envelope(value, code) {
  if (!value || value.source !== SOURCE2 || value.mode !== "demo" || value.readOnly !== true || !Array.isArray(value.data)) fail21(code);
  return value.data;
}
__name(envelope, "envelope");
function normalizeOkxDemoFill(row) {
  if (!row || row.instType !== "SWAP" || !ALLOWED_INSTRUMENTS4.has(row.instId) || typeof row.billId !== "string" || !/^\d+$/.test(row.billId) || typeof row.tradeId !== "string" || !row.tradeId || row.feeCcy !== "USDT" || !["long", "short", "net"].includes(row.posSide) || typeof row.subType !== "string" || !/^\d+$/.test(row.subType)) {
    fail21("OKX_DEMO_FILL_NOT_NORMALIZABLE");
  }
  const fillPnlUsdt = finiteDecimal(row.fillPnl, "OKX_DEMO_FILL_PNL_INVALID");
  const feeUsdt = finiteDecimal(row.fee, "OKX_DEMO_FILL_FEE_INVALID");
  const netPnlUsdt = fillPnlUsdt + feeUsdt;
  if (!Number.isFinite(netPnlUsdt)) fail21("OKX_DEMO_FILL_NET_PNL_INVALID");
  const source = "okx_demo_fills";
  const sourceRef = `${row.instId}:${row.billId}`;
  return Object.freeze({
    eventId: `${source}:${sourceRef}`,
    occurredAt: timestamp(row.fillTime, "OKX_DEMO_FILL_TIME_INVALID"),
    pnlUsdt: netPnlUsdt,
    source,
    sourceRef,
    details: Object.freeze({
      instrumentId: row.instId,
      tradeId: row.tradeId,
      fillPnlUsdt,
      feeUsdt,
      feeCurrency: row.feeCcy,
      positionSide: row.posSide,
      subtype: row.subType,
      accounting: "fillPnl_plus_fee"
    })
  });
}
__name(normalizeOkxDemoFill, "normalizeOkxDemoFill");
function normalizeOkxDemoFundingBill(row) {
  if (!row || row.instType !== "SWAP" || !ALLOWED_INSTRUMENTS4.has(row.instId) || row.ccy !== "USDT" || row.mgnMode !== "isolated" || row.type !== "8" || !["173", "174"].includes(row.subType) || typeof row.billId !== "string" || !/^\d+$/.test(row.billId)) {
    fail21("OKX_DEMO_FUNDING_NOT_NORMALIZABLE");
  }
  const balanceChangeUsdt = finiteDecimal(row.balChg, "OKX_DEMO_FUNDING_BALANCE_CHANGE_INVALID");
  const reportedPnlUsdt = finiteDecimal(row.pnl, "OKX_DEMO_FUNDING_PNL_INVALID");
  if (row.subType === "173" && balanceChangeUsdt > 0 || row.subType === "174" && balanceChangeUsdt < 0) {
    fail21("OKX_DEMO_FUNDING_SIGN_MISMATCH");
  }
  const source = "okx_demo_funding";
  const sourceRef = `${row.instId}:${row.billId}`;
  return Object.freeze({
    eventId: `${source}:${sourceRef}`,
    occurredAt: timestamp(row.ts, "OKX_DEMO_FUNDING_TIME_INVALID"),
    pnlUsdt: balanceChangeUsdt,
    source,
    sourceRef,
    details: Object.freeze({
      instrumentId: row.instId,
      billId: row.billId,
      subtype: row.subType,
      currency: row.ccy,
      marginMode: row.mgnMode,
      balanceChangeUsdt,
      reportedPnlUsdt,
      accounting: "signed_balChg_only"
    })
  });
}
__name(normalizeOkxDemoFundingBill, "normalizeOkxDemoFundingBill");
function commitOkxDemoPnlImportPage({
  streamKey,
  page,
  ledger,
  cursorBillId,
  complete,
  committedAt,
  baselineHighWaterBillId
} = {}) {
  if (typeof streamKey !== "string") fail21("INVALID_IMPORT_STREAM_KEY");
  const match = streamKey.match(/^(okx_demo_(fills|funding)):(BTC|ETH)-USDT-SWAP$/);
  if (!match) fail21("INVALID_IMPORT_STREAM_KEY");
  const rows3 = envelope(page, "OKX_DEMO_IMPORT_PAGE_ENVELOPE_INVALID");
  const events = rows3.map(match[2] === "fills" ? normalizeOkxDemoFill : normalizeOkxDemoFundingBill);
  if (!ledger || typeof ledger.commitRealizedPnlImportPage !== "function") {
    fail21("ATOMIC_IMPORT_LEDGER_REQUIRED");
  }
  return ledger.commitRealizedPnlImportPage({
    streamKey,
    events,
    cursorBillId,
    complete,
    committedAt,
    baselineHighWaterBillId
  });
}
__name(commitOkxDemoPnlImportPage, "commitOkxDemoPnlImportPage");

// src/okx-demo-history-importer.js
var INSTRUMENTS = ["BTC-USDT-SWAP", "ETH-USDT-SWAP"];
var SOURCE3 = "OKX_DEMO_PRIVATE_REST";
function fail22(code) {
  throw new Error(code);
}
__name(fail22, "fail");
function streamConfig(kind) {
  if (kind === "fills") return {
    streamPrefix: "okx_demo_fills",
    fetchName: "getFillsHistory"
  };
  if (kind === "funding") return {
    streamPrefix: "okx_demo_funding",
    fetchName: "getFundingBillsHistory"
  };
  fail22("INVALID_IMPORT_STREAM_KIND");
}
__name(streamConfig, "streamConfig");
async function syncOkxDemoPnlHistory({
  mode,
  accountClient,
  ledger,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  limit = 100,
  maxPagesPerStream = 2
} = {}) {
  if (mode !== "demo") fail22("DEMO_MODE_REQUIRED");
  if (!accountClient || !ledger || typeof ledger.getImportCheckpoint !== "function" || typeof ledger.commitRealizedPnlImportPage !== "function") {
    fail22("IMPORT_DEPENDENCIES_REQUIRED");
  }
  if (typeof clock !== "function") fail22("INVALID_IMPORT_CLOCK");
  const committedAt = clock();
  if (!Number.isSafeInteger(committedAt) || committedAt < 0) fail22("INVALID_IMPORT_CLOCK");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail22("INVALID_HISTORY_LIMIT");
  if (!Number.isSafeInteger(maxPagesPerStream) || maxPagesPerStream < 1 || maxPagesPerStream > 20) {
    fail22("INVALID_IMPORT_PAGE_BUDGET");
  }
  const results = [];
  for (const kind of ["fills", "funding"]) {
    const config = streamConfig(kind);
    const fetchPage = accountClient[config.fetchName];
    if (typeof fetchPage !== "function") fail22("OKX_DEMO_HISTORY_METHOD_REQUIRED");
    for (const instId of INSTRUMENTS) {
      const streamKey = `${config.streamPrefix}:${instId}`;
      let checkpoint = await ledger.getImportCheckpoint(streamKey);
      if (checkpoint?.complete) {
        if (!checkpoint.baselineHighWaterBillId) {
          if (typeof ledger.backfillImportBaselineHighWater !== "function") fail22("IMPORT_BASELINE_BACKFILL_REQUIRED");
          await ledger.backfillImportBaselineHighWater(streamKey, clock());
        }
        results.push({ streamKey, skipped: true, reason: "ALREADY_COMPLETE" });
        continue;
      }
      let pagesThisRun = 0;
      let appendedThisRun = 0;
      let duplicatesThisRun = 0;
      while (pagesThisRun < maxPagesPerStream) {
        checkpoint = await ledger.getImportCheckpoint(streamKey);
        if (checkpoint?.complete) break;
        const after = checkpoint?.cursorBillId ?? void 0;
        let taggedPage;
        const pageResult = await collectOkxDemoHistoryPages({
          instId,
          after,
          limit,
          maxPages: 1,
          fetchPage: /* @__PURE__ */ __name(async (args) => {
            taggedPage = await fetchPage(args);
            if (!taggedPage || taggedPage.source !== SOURCE3 || taggedPage.mode !== "demo" || taggedPage.readOnly !== true || !Array.isArray(taggedPage.data)) {
              fail22("OKX_DEMO_HISTORY_ENVELOPE_INVALID");
            }
            return taggedPage.data;
          }, "fetchPage")
        });
        const rows3 = pageResult.records;
        const cursorBillId = pageResult.oldestBillId;
        const complete = pageResult.complete;
        const importRows = kind === "funding" ? rows3.filter((row) => row.subType === "173" || row.subType === "174") : rows3;
        const pageEnvelope = Object.freeze({
          source: SOURCE3,
          mode: "demo",
          readOnly: true,
          data: importRows
        });
        const committed = await commitOkxDemoPnlImportPage({
          streamKey,
          page: pageEnvelope,
          ledger,
          cursorBillId,
          complete,
          committedAt: clock(),
          baselineHighWaterBillId: checkpoint?.baselineHighWaterBillId ?? taggedPage.data[0]?.billId
        });
        pagesThisRun += 1;
        appendedThisRun += committed.appended;
        duplicatesThisRun += committed.duplicates;
        if (complete) break;
        if (!pageResult.nextAfter) fail22("IMPORT_CURSOR_MISSING");
      }
      const finalCheckpoint = await ledger.getImportCheckpoint(streamKey);
      results.push(Object.freeze({
        streamKey,
        pagesThisRun,
        appendedThisRun,
        duplicatesThisRun,
        complete: finalCheckpoint?.complete === true,
        cursorBillId: finalCheckpoint?.cursorBillId ?? null,
        pagesCommitted: finalCheckpoint?.pagesCommitted ?? 0,
        rowsCommitted: finalCheckpoint?.rowsCommitted ?? 0
      }));
    }
  }
  return Object.freeze({
    mode: "demo",
    readOnly: true,
    orderExecution: false,
    streams: Object.freeze(results),
    complete: results.every((result) => result.skipped || result.complete)
  });
}
__name(syncOkxDemoPnlHistory, "syncOkxDemoPnlHistory");
function validateIncrementalPage(rows3, instId, after, limit) {
  if (!Array.isArray(rows3) || rows3.length > limit) fail22("INCREMENTAL_HISTORY_PAGE_INVALID");
  let prior;
  const seen = /* @__PURE__ */ new Set();
  for (const row of rows3) {
    if (!row || row.instId !== instId || typeof row.billId !== "string" || !/^\d{1,24}$/.test(row.billId)) fail22("INCREMENTAL_HISTORY_ROW_INVALID");
    const id = BigInt(row.billId);
    if (seen.has(row.billId) || prior !== void 0 && id >= prior) fail22("INCREMENTAL_HISTORY_ORDER_INVALID");
    if (after !== void 0 && id >= BigInt(after)) fail22("INCREMENTAL_HISTORY_CURSOR_NOT_ADVANCING");
    seen.add(row.billId);
    prior = id;
  }
}
__name(validateIncrementalPage, "validateIncrementalPage");
async function syncOkxDemoPnlHistoryIncremental({ mode, accountClient, ledger, clock = /* @__PURE__ */ __name(() => Date.now(), "clock"), limit = 100, maxPagesPerStream = 2 } = {}) {
  if (mode !== "demo") fail22("DEMO_MODE_REQUIRED");
  if (!accountClient || !ledger || typeof ledger.beginIncrementalRefresh !== "function" || typeof ledger.getIncrementalRefreshState !== "function" || typeof ledger.commitIncrementalPnlRefreshPage !== "function") fail22("INCREMENTAL_IMPORT_DEPENDENCIES_REQUIRED");
  if (typeof clock !== "function" || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(maxPagesPerStream) || maxPagesPerStream < 1 || maxPagesPerStream > 20) fail22("INVALID_INCREMENTAL_IMPORT_CONFIGURATION");
  const results = [];
  for (const kind of ["fills", "funding"]) {
    const fetchName = kind === "fills" ? "getFillsHistory" : "getFundingBillsHistory", normalize = kind === "fills" ? normalizeOkxDemoFill : normalizeOkxDemoFundingBill;
    if (typeof accountClient[fetchName] !== "function") fail22("OKX_DEMO_HISTORY_METHOD_REQUIRED");
    for (const instId of INSTRUMENTS) {
      const streamKey = "okx_demo_" + kind + ":" + instId;
      await ledger.beginIncrementalRefresh(streamKey, clock());
      let pagesThisRun = 0;
      while (pagesThisRun < maxPagesPerStream) {
        const state2 = await ledger.getIncrementalRefreshState(streamKey);
        if (!state2 || state2.status !== "RUNNING") break;
        const after = state2.inProgressAfterBillId ?? void 0, tagged = await accountClient[fetchName]({ instId, after, limit });
        if (!tagged || tagged.source !== SOURCE3 || tagged.mode !== "demo" || tagged.readOnly !== true || !Array.isArray(tagged.data)) fail22("OKX_DEMO_HISTORY_ENVELOPE_INVALID");
        const rows3 = tagged.data;
        validateIncrementalPage(rows3, instId, after, limit);
        const targetIndex = rows3.findIndex((row) => row.billId === state2.targetHighWaterBillId), scanned = targetIndex >= 0 ? rows3.slice(0, targetIndex + 1) : rows3;
        const historyExhausted = state2.targetHighWaterBillId === "0" && rows3.length < limit;
        const status = targetIndex >= 0 || historyExhausted ? "COMPLETE" : rows3.length < limit ? "HISTORY_GAP" : "RUNNING";
        const events = scanned.filter((row) => kind !== "funding" || ["173", "174"].includes(row.subType)).map(normalize);
        await ledger.commitIncrementalPnlRefreshPage({ streamKey, records: scanned, events, cursorBillId: scanned.at(-1)?.billId ?? null, status, committedAt: clock(), historyExhausted, pageLimit: limit });
        pagesThisRun++;
        if (status !== "RUNNING") break;
      }
      const state = await ledger.getIncrementalRefreshState(streamKey);
      if (!state) fail22("INCREMENTAL_REFRESH_STATE_MISSING");
      results.push(Object.freeze({
        streamKey,
        status: state.status,
        pagesThisRun,
        cursorBillId: state.inProgressAfterBillId,
        lastSuccessfulHighWaterBillId: state.lastSuccessfulHighWaterBillId,
        pagesCommitted: state.pagesCommitted,
        rowsCommitted: state.rowsCommitted
      }));
    }
  }
  return Object.freeze({ mode: "demo", readOnly: true, orderExecution: false, streams: Object.freeze(results), complete: results.length === 4 && results.every((x) => x.status === "COMPLETE") });
}
__name(syncOkxDemoPnlHistoryIncremental, "syncOkxDemoPnlHistoryIncremental");

// src/okx-demo-execution-runtime.js
function fail23(code) {
  throw new Error(code);
}
__name(fail23, "fail");
var text3 = /* @__PURE__ */ __name((value) => typeof value === "string" && value.trim().length > 0, "text");
function vnRiskWindow(now, initialEquityUsdt) {
  const offset = 7 * 60 * 60 * 1e3, localNow = now + offset;
  const dayStart = Math.floor(localNow / 864e5) * 864e5 - offset;
  const weekday = new Date(localNow).getUTCDay(), daysSinceMonday = (weekday + 6) % 7;
  return Object.freeze({
    now,
    dayStart,
    weekStart: dayStart - daysSinceMonday * 864e5,
    initialEquityUsdt,
    maxSnapshotAgeMs: 5e3,
    maxPnlAgeMs: 3e5
  });
}
__name(vnRiskWindow, "vnRiskWindow");
async function createOkxDemoExecutionRuntime({
  env,
  accessIdentity = null,
  fetchImpl = globalThis.fetch,
  cryptoProvider = globalThis.crypto,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock")
} = {}) {
  if (!env || env.OKX_DEMO_MODE !== "demo") fail23("DEMO_MODE_REQUIRED");
  if (env.OKX_DEMO_EXECUTION_ENABLED !== "true") fail23("DEMO_EXECUTION_FEATURE_FLAG_REQUIRED");
  const orderWritesEnabled = env.OKX_DEMO_ORDER_WRITES_ENABLED === "true";
  for (const key of ["GOOGLE_REVIEWER_SUBJECTS", "OKX_DEMO_EXECUTION_SCOPE_ID"]) {
    if (!text3(env[key])) fail23("PREVIEW_EXECUTION_CONFIGURATION_REQUIRED");
  }
  if (typeof fetchImpl !== "function" || !cryptoProvider?.subtle || typeof clock !== "function") fail23("PREVIEW_RUNTIME_PLATFORM_REQUIRED");
  const allowedSubjects = env.GOOGLE_REVIEWER_SUBJECTS.split(",").map((value) => value.trim());
  if (!allowedSubjects.length || allowedSubjects.some((value) => !value) || new Set(allowedSubjects).size !== allowedSubjects.length) fail23("GOOGLE_REVIEWER_CONFIGURATION_INVALID");
  const ledger = getOkxDemoExecutionLedgerStub(env);
  let authenticateGoogle = /* @__PURE__ */ __name(async () => null, "authenticateGoogle");
  if (text3(env.GOOGLE_OAUTH_CLIENT_ID)) {
    try {
      authenticateGoogle = createGoogleReviewerAuthenticator({
        clientId: env.GOOGLE_OAUTH_CLIENT_ID,
        allowedSubjects,
        fetchImpl,
        cryptoProvider,
        clock
      });
    } catch {
      authenticateGoogle = /* @__PURE__ */ __name(async () => null, "authenticateGoogle");
    }
  }
  const authenticateRequest = accessIdentity ? createCloudflareAccessReviewerAuthenticator({
    executionLedger: ledger,
    identity: accessIdentity,
    expectedEmail: env.OKX_DEMO_ACCESS_REVIEWER_EMAIL,
    cryptoProvider,
    clock,
    subject: env.OKX_DEMO_ACCESS_REVIEWER_SUBJECT || "cloudflare-access-owner"
  }) : createGoogleReviewerSessionAuthenticator({ executionLedger: ledger, cryptoProvider, clock });
  const authenticate = authenticateRequest;
  const oauthHandler = createGoogleReviewerOAuthHandler({
    env,
    executionLedger: ledger,
    authenticateGoogle,
    fetchImpl,
    cryptoProvider,
    clock
  });
  const hasDemoCredentials = ["OKX_DEMO_API_KEY", "OKX_DEMO_SECRET_KEY", "OKX_DEMO_PASSPHRASE"].every((key) => text3(env[key]));
  if (!hasDemoCredentials) {
    return async (request) => {
      const oauthResponse = await oauthHandler(request);
      return oauthResponse || new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    };
  }
  const readSigner = createOkxDemoWebCryptoSigner({
    mode: "demo",
    readOnly: true,
    apiKey: env.OKX_DEMO_API_KEY,
    secretKey: env.OKX_DEMO_SECRET_KEY,
    passphrase: env.OKX_DEMO_PASSPHRASE,
    cryptoProvider,
    clock
  });
  const accountClient = createOkxDemoWorkerAccountClient({
    mode: "demo",
    readOnly: true,
    signer: readSigner,
    fetchImpl,
    timeoutMs: 5e3
  });
  const publicClient = createOkxPublicSwapClient({ fetchImpl, timeoutMs: 5e3 });
  const policy = DEFAULT_FUTURES_POLICY;
  const getRiskWindow = /* @__PURE__ */ __name(async () => {
    const baseline = await ledger.getInitialEquityBaseline();
    if (!baseline || typeof baseline.equityUsdt !== "number" || baseline.equityUsdt <= 0) fail23("STRATEGY_EQUITY_BASELINE_REQUIRED");
    const now = clock();
    if (!Number.isSafeInteger(now) || now <= 0) fail23("INVALID_RISK_WINDOW_CLOCK");
    return vnRiskWindow(now, baseline.equityUsdt);
  }, "getRiskWindow");
  const getStrategyRiskMetrics = createStrategyRiskMetricsProvider({ ledger, getRiskWindow });
  const riskStateProvider = createOkxDemoRiskStateProvider({
    mode: "demo",
    accountClient,
    publicClient,
    getStrategyRiskMetrics,
    clock,
    maxMarketDataAgeMs: policy.maxMarketDataAgeMs,
    maxAccountSnapshotAgeMs: 5e3,
    maxLeverage: policy.maxLeverage
  });
  async function refreshRiskState() {
    const initial = await syncOkxDemoPnlHistory({
      mode: "demo",
      accountClient,
      ledger,
      clock,
      limit: 100,
      maxPagesPerStream: 2
    });
    if (initial.complete) {
      await syncOkxDemoPnlHistoryIncremental({
        mode: "demo",
        accountClient,
        ledger,
        clock,
        limit: 100,
        maxPagesPerStream: 2
      });
    }
    await syncOkxDemoEquitySnapshot({ mode: "demo", accountClient, ledger, clock, maxExchangeSnapshotAgeMs: 3e4 });
    return riskStateProvider();
  }
  __name(refreshRiskState, "refreshRiskState");
  const approvalGate = createOkxDemoDurableApprovalGate({ ledger, authenticateRequest: authenticate });
  const signerAuthority = Object.freeze({ capability: "preview-demo-order-signing" });
  const orderSigner = {
    mode: "demo",
    writeEnabled: true,
    async signOrder(input) {
      if (input?.authority !== signerAuthority || !input?.proposal) fail23("SIGNING_AUTHORITY_REQUIRED");
      const [instrument, config] = await Promise.all([
        publicClient.getInstrument(input.proposal.instrumentId),
        accountClient.getAccountConfig()
      ]);
      if (config?.source !== "OKX_DEMO_PRIVATE_REST" || config.mode !== "demo" || config.readOnly !== true || config.data?.length !== 1) fail23("TRUSTED_ACCOUNT_CONFIG_REQUIRED");
      const positionMode = config.data[0].posMode;
      if (!["net_mode", "long_short_mode"].includes(positionMode)) fail23("UNSUPPORTED_POSITION_MODE");
      const signer = createOkxDemoOrderSigner({
        mode: "demo",
        writeEnabled: true,
        apiKey: env.OKX_DEMO_API_KEY,
        secretKey: env.OKX_DEMO_SECRET_KEY,
        passphrase: env.OKX_DEMO_PASSPHRASE,
        signingAuthority: signerAuthority,
        trustedPolicy: { instrument, positionMode, maxNotionalUsdt: policy.maxPositionNotionalUsdt, maxMarketDataAgeMs: policy.maxMarketDataAgeMs },
        trustedMarketSnapshotProvider: /* @__PURE__ */ __name((instId) => publicClient.getMarketSnapshot(instId), "trustedMarketSnapshotProvider"),
        cryptoProvider,
        clock
      });
      return signer.signOrder(input);
    }
  };
  const executionClient = createOkxDemoExecutionClient({
    mode: "demo",
    writeEnabled: true,
    signer: orderSigner,
    signerAuthority,
    ledger,
    getReconciledState: refreshRiskState,
    getLeverageInfo: /* @__PURE__ */ __name((instId) => accountClient.getLeverageInfo(instId), "getLeverageInfo"),
    policy,
    fetchImpl,
    timeoutMs: 8e3,
    clock
  });
  const reconciler = createOkxDemoOrderReconciler({
    mode: "demo",
    accountClient,
    getRiskState: refreshRiskState,
    ledger,
    clock,
    maxSnapshotAgeMs: 5e3
  });
  const coordinator = createOkxDemoExecutionCoordinator({
    mode: "demo",
    accountScopeId: env.OKX_DEMO_EXECUTION_SCOPE_ID,
    getRiskState: refreshRiskState,
    publicClient,
    ledger,
    approvalGate,
    executionClient,
    reconciler,
    policy,
    cryptoProvider,
    clock,
    approvalTtlMs: 6e4,
    maxSnapshotAgeMs: 5e3
  });
  const executionHandler = createOkxDemoExecutionHttpHandler({
    enabled: env.OKX_DEMO_EXECUTION_ENABLED === "true",
    orderWritesEnabled,
    coordinator,
    ledger,
    authenticateRequest: authenticate,
    readAccount: /* @__PURE__ */ __name(async () => {
      const safeRead = /* @__PURE__ */ __name(async (stage, operation) => {
        try {
          return await operation();
        } catch (error) {
          const name = typeof error?.name === "string" ? error.name : "UnknownError";
          const safeName = name.replace(/[^A-Za-z0-9]/g, "").slice(0, 32) || "UnknownError";
          console.error("OKX_DEMO_ACCOUNT_READ_FAILED", JSON.stringify({ stage, errorType: safeName }));
          fail23("ACCOUNT_READ_" + stage.toUpperCase() + "_" + safeName.toUpperCase());
        }
      }, "safeRead");
      const [balance, accountPositionRisk, positions, accountConfig] = await Promise.all([
        safeRead("balance", () => accountClient.getBalance()),
        safeRead("position_risk", () => accountClient.getAccountPositionRisk()),
        safeRead("positions", () => accountClient.getPositions()),
        safeRead("account_config", () => accountClient.getAccountConfig())
      ]);
      if (![balance, accountPositionRisk, positions, accountConfig].every((x) => x?.mode === "demo" && x.readOnly === true && x.source === "OKX_DEMO_PRIVATE_REST" && Array.isArray(x.data))) fail23("UNTRUSTED_DEMO_ACCOUNT_RESPONSE");
      if (balance.data.length !== 1 || accountPositionRisk.data.length !== 1 || accountConfig.data.length !== 1) fail23("OKX_DEMO_ACCOUNT_SNAPSHOT_INVALID");
      const snapshot = accountPositionRisk.data[0];
      const timestamp2 = Number(snapshot.ts), now = clock();
      if (!Number.isSafeInteger(timestamp2) || timestamp2 <= 0 || timestamp2 > now || now - timestamp2 > 5e3 || !Array.isArray(snapshot.posData) || !Array.isArray(snapshot.balData)) fail23("ACCOUNT_POSITION_SNAPSHOT_STALE");
      const positionSignature3 = /* @__PURE__ */ __name((rows3) => JSON.stringify(rows3.filter((row) => row && Number(row.pos) !== 0).map((row) => {
        if (!["BTC-USDT-SWAP", "ETH-USDT-SWAP"].includes(row.instId) || row.instType !== "SWAP" || !["net", "long", "short"].includes(row.posSide) || !["isolated", "cross"].includes(row.mgnMode)) fail23("POSITION_SNAPSHOT_INVALID");
        const pos = Number(row.pos);
        if (!Number.isFinite(pos)) fail23("POSITION_SNAPSHOT_INVALID");
        return { instId: row.instId, posSide: row.posSide, mgnMode: row.mgnMode, ccy: row.ccy ?? "", pos };
      }).sort((a, b) => (a.instId + a.posSide).localeCompare(b.instId + b.posSide))), "positionSignature");
      if (positionSignature3(snapshot.posData) !== positionSignature3(positions.data)) fail23("ACCOUNT_POSITION_SNAPSHOT_MISMATCH");
      const compactPositions = positions.data.map((row) => ({
        instId: row.instId,
        pos: row.pos,
        posSide: row.posSide,
        mgnMode: row.mgnMode,
        lever: row.lever,
        avgPx: row.avgPx,
        markPx: row.markPx,
        liqPx: row.liqPx,
        uTime: row.uTime
      }));
      return Object.freeze({
        snapshotTimestamp: timestamp2,
        balance: balance.data[0].details,
        positions: compactPositions,
        accountConfig: { acctLv: accountConfig.data[0].acctLv, posMode: accountConfig.data[0].posMode }
      });
    }, "readAccount")
  });
  return async (request) => {
    const oauthResponse = await oauthHandler(request);
    if (oauthResponse) return oauthResponse;
    return executionHandler(request);
  };
}
__name(createOkxDemoExecutionRuntime, "createOkxDemoExecutionRuntime");

// src/okx-demo-durable-object-ledger.js
var SOURCE4 = "OKX_DEMO_PRIVATE_REST";
var MAX_DETAILS_BYTES = 8192;
var validText = /* @__PURE__ */ __name((value) => typeof value === "string" && value.trim().length > 0, "validText");
var validTime = /* @__PURE__ */ __name((value) => Number.isSafeInteger(value) && value > 0, "validTime");
var validFinite = /* @__PURE__ */ __name((value) => typeof value === "number" && Number.isFinite(value), "validFinite");
function fail24(code) {
  throw new Error(code);
}
__name(fail24, "fail");
function safeDetails(value) {
  if (value === void 0) return "{}";
  if (!value || typeof value !== "object" || Array.isArray(value)) fail24("INVALID_LEDGER_DETAILS");
  const json3 = JSON.stringify(value);
  if (typeof json3 !== "string" || new TextEncoder().encode(json3).byteLength > MAX_DETAILS_BYTES) {
    fail24("INVALID_LEDGER_DETAILS");
  }
  return json3;
}
__name(safeDetails, "safeDetails");
function rows(cursor) {
  if (!cursor || typeof cursor.toArray !== "function") fail24("DO_SQL_CURSOR_INVALID");
  return cursor.toArray();
}
__name(rows, "rows");
var OkxDemoSnapshotLedger = class {
  static {
    __name(this, "OkxDemoSnapshotLedger");
  }
  constructor(ctx, env) {
    if (!ctx?.storage?.sql || typeof ctx.storage.sql.exec !== "function") {
      fail24("DO_SQLITE_STORAGE_REQUIRED");
    }
    this.ctx = ctx;
    this.env = env;
    const schema = [
      "CREATE TABLE IF NOT EXISTS okx_demo_equity_snapshots (event_id TEXT PRIMARY KEY CHECK(length(event_id) BETWEEN 1 AND 128), occurred_at INTEGER NOT NULL CHECK(occurred_at > 0), equity_usdt REAL NOT NULL CHECK(equity_usdt > 0), source TEXT NOT NULL CHECK(source = 'okx_demo_account_position_risk'), source_ref TEXT NOT NULL CHECK(length(source_ref) > 0), details_json TEXT NOT NULL)",
      "CREATE INDEX IF NOT EXISTS idx_okx_demo_equity_time ON okx_demo_equity_snapshots(occurred_at, event_id)",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_equity_no_update BEFORE UPDATE ON okx_demo_equity_snapshots BEGIN SELECT RAISE(ABORT, 'Demo equity snapshots are append-only'); END",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_equity_no_delete BEFORE DELETE ON okx_demo_equity_snapshots BEGIN SELECT RAISE(ABORT, 'Demo equity snapshots are append-only'); END",
      "CREATE TABLE IF NOT EXISTS okx_demo_cash_balance_snapshots (snapshot_id TEXT PRIMARY KEY CHECK(length(snapshot_id) BETWEEN 1 AND 128), occurred_at INTEGER NOT NULL CHECK(occurred_at > 0), cash_balance_usdt REAL NOT NULL CHECK(cash_balance_usdt >= 0), source TEXT NOT NULL CHECK(source = 'OKX_DEMO_PRIVATE_REST'), source_ref TEXT NOT NULL CHECK(length(source_ref) > 0), details_json TEXT NOT NULL)",
      "CREATE INDEX IF NOT EXISTS idx_okx_demo_cash_time ON okx_demo_cash_balance_snapshots(occurred_at, snapshot_id)",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_cash_no_update BEFORE UPDATE ON okx_demo_cash_balance_snapshots BEGIN SELECT RAISE(ABORT, 'Demo cash snapshots are append-only'); END",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_cash_no_delete BEFORE DELETE ON okx_demo_cash_balance_snapshots BEGIN SELECT RAISE(ABORT, 'Demo cash snapshots are append-only'); END",
      "CREATE TABLE IF NOT EXISTS okx_demo_scheduler_lock (lock_name TEXT PRIMARY KEY, token TEXT NOT NULL, lease_until INTEGER NOT NULL CHECK(lease_until > 0))"
    ];
    for (const statement of schema) ctx.storage.sql.exec(statement);
  }
  appendEquitySnapshot({ eventId, occurredAt, equityUsdt, source, sourceRef, details } = {}) {
    if (!validText(eventId) || eventId.length > 128 || !validTime(occurredAt) || !validFinite(equityUsdt) || equityUsdt <= 0 || source !== "okx_demo_account_position_risk" || !validText(sourceRef)) {
      fail24("INVALID_EQUITY_SNAPSHOT");
    }
    const detailsJson = safeDetails(details);
    const sql = this.ctx.storage.sql;
    const prior = rows(sql.exec(
      "SELECT * FROM okx_demo_equity_snapshots WHERE event_id = ?",
      eventId
    ))[0];
    if (prior) {
      const same = prior.occurred_at === occurredAt && prior.equity_usdt === equityUsdt && prior.source === source && prior.source_ref === sourceRef && prior.details_json === detailsJson;
      if (!same) fail24("LEDGER_EVENT_ID_COLLISION");
      return Object.freeze({ appended: false, duplicate: true, eventId });
    }
    sql.exec(
      "INSERT INTO okx_demo_equity_snapshots (event_id, occurred_at, equity_usdt, source, source_ref, details_json) VALUES (?, ?, ?, ?, ?, ?)",
      eventId,
      occurredAt,
      equityUsdt,
      source,
      sourceRef,
      detailsJson
    );
    return Object.freeze({ appended: true, duplicate: false, eventId });
  }
  appendCashBalanceSnapshot({ snapshotId, occurredAt, cashBalanceUsdt, source = SOURCE4, sourceRef, details } = {}) {
    if (!validText(snapshotId) || snapshotId.length > 128 || !validTime(occurredAt) || !validFinite(cashBalanceUsdt) || cashBalanceUsdt < 0 || source !== SOURCE4 || !validText(sourceRef)) fail24("INVALID_CASH_BALANCE_SNAPSHOT");
    const detailsJson = safeDetails(details);
    const sql = this.ctx.storage.sql;
    const prior = rows(sql.exec(
      "SELECT * FROM okx_demo_cash_balance_snapshots WHERE snapshot_id = ?",
      snapshotId
    ))[0];
    if (prior) {
      const same = prior.occurred_at === occurredAt && prior.cash_balance_usdt === cashBalanceUsdt && prior.source === source && prior.source_ref === sourceRef && prior.details_json === detailsJson;
      if (!same) fail24("CASH_BALANCE_SNAPSHOT_ID_COLLISION");
      return Object.freeze({ appended: false, duplicate: true, snapshotId });
    }
    sql.exec(
      "INSERT INTO okx_demo_cash_balance_snapshots (snapshot_id, occurred_at, cash_balance_usdt, source, source_ref, details_json) VALUES (?, ?, ?, ?, ?, ?)",
      snapshotId,
      occurredAt,
      cashBalanceUsdt,
      source,
      sourceRef,
      detailsJson
    );
    return Object.freeze({ appended: true, duplicate: false, snapshotId });
  }
  getCashBalanceSnapshots({ from, to, limit = 1e3 } = {}) {
    if (from !== void 0 && (!Number.isSafeInteger(from) || from < 0) || to !== void 0 && (!Number.isSafeInteger(to) || to < 0) || from !== void 0 && to !== void 0 && from > to || !Number.isSafeInteger(limit) || limit < 1 || limit > 1e4) {
      fail24("INVALID_CASH_BALANCE_SNAPSHOT_RANGE");
    }
    const clauses = [], params = [];
    if (from !== void 0) {
      clauses.push("occurred_at >= ?");
      params.push(from);
    }
    if (to !== void 0) {
      clauses.push("occurred_at <= ?");
      params.push(to);
    }
    params.push(limit);
    const query = "SELECT * FROM okx_demo_cash_balance_snapshots" + (clauses.length ? " WHERE " + clauses.join(" AND ") : "") + " ORDER BY occurred_at, snapshot_id LIMIT ?";
    return rows(this.ctx.storage.sql.exec(query, ...params)).map((row) => ({
      snapshotId: row.snapshot_id,
      occurredAt: row.occurred_at,
      cashBalanceUsdt: row.cash_balance_usdt,
      source: row.source,
      sourceRef: row.source_ref,
      details: JSON.parse(row.details_json)
    }));
  }
  getEquitySnapshots({ from, to, limit = 1e3 } = {}) {
    if (from !== void 0 && (!Number.isSafeInteger(from) || from < 0) || to !== void 0 && (!Number.isSafeInteger(to) || to < 0) || from !== void 0 && to !== void 0 && from > to || !Number.isSafeInteger(limit) || limit < 1 || limit > 1e4) {
      fail24("INVALID_EQUITY_SNAPSHOT_RANGE");
    }
    const clauses = [], params = [];
    if (from !== void 0) {
      clauses.push("occurred_at >= ?");
      params.push(from);
    }
    if (to !== void 0) {
      clauses.push("occurred_at <= ?");
      params.push(to);
    }
    params.push(limit);
    const query = "SELECT * FROM okx_demo_equity_snapshots" + (clauses.length ? " WHERE " + clauses.join(" AND ") : "") + " ORDER BY occurred_at, event_id LIMIT ?";
    return rows(this.ctx.storage.sql.exec(query, ...params)).map((row) => ({
      eventId: row.event_id,
      eventType: "equity_snapshot",
      occurredAt: row.occurred_at,
      equityUsdt: row.equity_usdt,
      source: row.source,
      sourceRef: row.source_ref,
      details: JSON.parse(row.details_json)
    }));
  }
  getEvents({ eventType } = {}) {
    if (eventType !== void 0 && eventType !== "equity_snapshot") fail24("INVALID_LEDGER_EVENT_TYPE");
    return this.getEquitySnapshots().map((row) => ({
      eventId: row.eventId,
      eventType: "equity_snapshot",
      occurredAt: row.occurredAt,
      pnlUsdt: null,
      equityUsdt: row.equityUsdt,
      source: row.source,
      sourceRef: row.sourceRef,
      details: row.details
    }));
  }
  claimSnapshotRun({ token, now, leaseMs = 3e4 } = {}) {
    if (!validText(token) || token.length > 128 || !validTime(now) || !Number.isSafeInteger(leaseMs) || leaseMs < 5e3 || leaseMs > 12e4) {
      fail24("INVALID_SNAPSHOT_RUN_LEASE");
    }
    const sql = this.ctx.storage.sql;
    const current = rows(sql.exec(
      "SELECT token, lease_until FROM okx_demo_scheduler_lock WHERE lock_name = ?",
      "snapshot_sync"
    ))[0];
    if (current && current.lease_until > now) {
      return Object.freeze({ claimed: false, leaseUntil: current.lease_until });
    }
    const leaseUntil = now + leaseMs;
    if (!Number.isSafeInteger(leaseUntil)) fail24("INVALID_SNAPSHOT_RUN_LEASE");
    sql.exec(
      "INSERT INTO okx_demo_scheduler_lock (lock_name, token, lease_until) VALUES (?, ?, ?) ON CONFLICT(lock_name) DO UPDATE SET token = excluded.token, lease_until = excluded.lease_until",
      "snapshot_sync",
      token,
      leaseUntil
    );
    return Object.freeze({ claimed: true, leaseUntil });
  }
  releaseSnapshotRun({ token } = {}) {
    if (!validText(token) || token.length > 128) fail24("INVALID_SNAPSHOT_RUN_TOKEN");
    const sql = this.ctx.storage.sql;
    const current = rows(sql.exec(
      "SELECT token FROM okx_demo_scheduler_lock WHERE lock_name = ?",
      "snapshot_sync"
    ))[0];
    if (!current || current.token !== token) return false;
    sql.exec("DELETE FROM okx_demo_scheduler_lock WHERE lock_name = ?", "snapshot_sync");
    return true;
  }
  getLatestSnapshotTimes() {
    const equity = rows(this.ctx.storage.sql.exec(
      "SELECT occurred_at FROM okx_demo_equity_snapshots ORDER BY occurred_at DESC, event_id DESC LIMIT 1"
    ))[0];
    const cash = rows(this.ctx.storage.sql.exec(
      "SELECT occurred_at FROM okx_demo_cash_balance_snapshots ORDER BY occurred_at DESC, snapshot_id DESC LIMIT 1"
    ))[0];
    return Object.freeze({
      equitySnapshotAt: equity?.occurred_at ?? null,
      cashBalanceSnapshotAt: cash?.occurred_at ?? null
    });
  }
};

// src/okx-demo-worker.js
var MIN_INTERVAL_MS = 6e4;
var LEASE_MS = 3e4;
var OBJECT_NAME = "okx-demo-preview-single-account";
function fail25(code) {
  throw new Error(code);
}
__name(fail25, "fail");
async function runOkxDemoSnapshotCron(env, clock = () => Date.now()) {
  if (!env || env.OKX_DEMO_MODE !== "demo") fail25("DEMO_MODE_REQUIRED");
  if (!env.OKX_DEMO_LEDGER || typeof env.OKX_DEMO_LEDGER.idFromName !== "function" || typeof env.OKX_DEMO_LEDGER.get !== "function") fail25("DEMO_LEDGER_BINDING_REQUIRED");
  const now = clock();
  if (!Number.isSafeInteger(now) || now <= 0) fail25("INVALID_SCHEDULER_CLOCK");
  const id = env.OKX_DEMO_LEDGER.idFromName(OBJECT_NAME);
  const ledger = env.OKX_DEMO_LEDGER.get(id);
  const latest = await ledger.getLatestSnapshotTimes();
  const times = [latest?.equitySnapshotAt ?? null, latest?.cashBalanceSnapshotAt ?? null].filter((value) => value !== null);
  if (times.some((value) => !Number.isSafeInteger(value) || value <= 0 || value > now)) {
    return Object.freeze({
      status: "ATTENTION_REQUIRED",
      reason: "SNAPSHOT_CLOCK_SKEW",
      mode: "demo",
      readOnly: true,
      orderExecution: false
    });
  }
  const due = times.length !== 2 || times.some((value) => now - value >= MIN_INTERVAL_MS);
  if (!due) {
    return Object.freeze({
      status: "NOT_DUE",
      mode: "demo",
      readOnly: true,
      orderExecution: false,
      nextDueAt: Math.min(...times) + MIN_INTERVAL_MS
    });
  }
  const token = globalThis.crypto?.randomUUID?.();
  if (!token) fail25("SECURE_RANDOM_UNAVAILABLE");
  const lease = await ledger.claimSnapshotRun({ token, now, leaseMs: LEASE_MS });
  if (!lease?.claimed) {
    return Object.freeze({
      status: "SKIPPED_ALREADY_RUNNING",
      mode: "demo",
      readOnly: true,
      orderExecution: false
    });
  }
  try {
    const signer = createOkxDemoWebCryptoSigner({
      mode: "demo",
      readOnly: true,
      apiKey: env.OKX_DEMO_API_KEY,
      secretKey: env.OKX_DEMO_SECRET_KEY,
      passphrase: env.OKX_DEMO_PASSPHRASE,
      cryptoProvider: globalThis.crypto,
      clock
    });
    const accountClient = createOkxDemoWorkerAccountClient({
      mode: "demo",
      readOnly: true,
      signer,
      fetchImpl: globalThis.fetch,
      timeoutMs: 5e3
    });
    const sync = await syncOkxDemoReadOnlySnapshots({
      mode: "demo",
      accountClient,
      ledger,
      clock
    });
    return Object.freeze({
      status: sync.equity.status === "ATTENTION_REQUIRED" || sync.cashBalance.status === "ATTENTION_REQUIRED" ? "PARTIAL_OR_FAILED" : "CAPTURE_ATTEMPTED",
      mode: "demo",
      readOnly: true,
      orderExecution: false,
      equity: sync.equity.status,
      cashBalance: sync.cashBalance.status
    });
  } finally {
    await ledger.releaseSnapshotRun({ token });
  }
}
__name(runOkxDemoSnapshotCron, "runOkxDemoSnapshotCron");
var okx_demo_worker_default = {
  async fetch(request, env, ctx) {
    if (env?.OKX_DEMO_EXECUTION_ENABLED !== "true") {
      return new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });
    }
    try {
      let accessIdentity = null;
      if (ctx?.access && typeof ctx.access.getIdentity === "function") {
        try {
          accessIdentity = await ctx.access.getIdentity();
        } catch {
          accessIdentity = null;
        }
      }
      const handle = await createOkxDemoExecutionRuntime({ env, accessIdentity });
      return await handle(request);
    } catch {
      return new Response(JSON.stringify({ error: "DEMO_EXECUTION_UNAVAILABLE" }), {
        status: 503,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store, max-age=0",
          "x-content-type-options": "nosniff"
        }
      });
    }
  },
  async scheduled(_event, env, ctx) {
    const task = runOkxDemoSnapshotCron(env).then((result) => {
      if (result.status === "ATTENTION_REQUIRED" || result.status === "PARTIAL_OR_FAILED") {
        console.error("OKX_DEMO_CRON_ATTENTION_REQUIRED");
      }
      return result;
    }).catch(() => {
      console.error("OKX_DEMO_CRON_FAILED");
    });
    ctx.waitUntil(task);
  }
};

// src/okx-demo-worker-durable-object.js
function fail26(code) {
  throw new Error(code);
}
__name(fail26, "fail");
function createOkxDemoSnapshotLedgerRpcClass(DurableObjectBase, LedgerClass = OkxDemoSnapshotLedger) {
  if (typeof DurableObjectBase !== "function" || typeof LedgerClass !== "function") {
    fail26("INVALID_DURABLE_OBJECT_RPC_CONFIGURATION");
  }
  return class OkxDemoSnapshotLedgerRpc extends DurableObjectBase {
    static {
      __name(this, "OkxDemoSnapshotLedgerRpc");
    }
    constructor(ctx, env) {
      super(ctx, env);
      this.ledger = new LedgerClass(ctx, env);
    }
    async getLatestSnapshotTimes() {
      return this.ledger.getLatestSnapshotTimes();
    }
    async getEvents(input) {
      return this.ledger.getEvents(input);
    }
    async getCashBalanceSnapshots(input) {
      return this.ledger.getCashBalanceSnapshots(input);
    }
    async claimSnapshotRun(input) {
      return this.ledger.claimSnapshotRun(input);
    }
    async releaseSnapshotRun(input) {
      return this.ledger.releaseSnapshotRun(input);
    }
    async appendEquitySnapshot(input) {
      return this.ledger.appendEquitySnapshot(input);
    }
    async appendCashBalanceSnapshot(input) {
      return this.ledger.appendCashBalanceSnapshot(input);
    }
  };
}
__name(createOkxDemoSnapshotLedgerRpcClass, "createOkxDemoSnapshotLedgerRpcClass");

// src/okx-demo-execution-ledger.js
var STATES = Object.freeze({
  AWAITING_APPROVAL: "AWAITING_APPROVAL",
  APPROVED: "APPROVED",
  SUBMITTING: "SUBMITTING",
  ACKNOWLEDGED: "ACKNOWLEDGED",
  REJECTED: "REJECTED",
  EXPIRED: "EXPIRED",
  UNKNOWN: "UNKNOWN",
  PARTIALLY_FILLED: "PARTIALLY_FILLED",
  PARTIALLY_FILLED_UNPROTECTED: "PARTIALLY_FILLED_UNPROTECTED",
  FILLED: "FILLED",
  CANCELED: "CANCELED",
  PROTECTION_FAILED: "PROTECTION_FAILED"
});
var RESERVED = Object.freeze([
  "AWAITING_APPROVAL",
  "APPROVED",
  "SUBMITTING",
  "UNKNOWN",
  "ACKNOWLEDGED",
  "PARTIALLY_FILLED",
  "PARTIALLY_FILLED_UNPROTECTED",
  "PROTECTION_FAILED",
  "FILLED",
  "CANCELED"
]);
var text4 = /* @__PURE__ */ __name((value) => typeof value === "string" && value.trim().length > 0, "text");
var positive4 = /* @__PURE__ */ __name((value) => typeof value === "number" && Number.isFinite(value) && value > 0, "positive");
var nonNegativeDecimalString = /* @__PURE__ */ __name((value) => typeof value === "string" && /^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/.test(value), "nonNegativeDecimalString");
var positiveDecimalString = /* @__PURE__ */ __name((value) => nonNegativeDecimalString(value) && /[1-9]/.test(value), "positiveDecimalString");
function compareDecimalStrings(a, b) {
  const parse = /* @__PURE__ */ __name((value) => {
    if (typeof value !== "string" || !/^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/.test(value)) fail27("INVALID_DECIMAL_STRING");
    const [whole, fraction = ""] = value.split(".");
    return { units: BigInt(whole + fraction), scale: fraction.length };
  }, "parse");
  const x = parse(a), y = parse(b), scale = Math.max(x.scale, y.scale);
  const left = x.units * 10n ** BigInt(scale - x.scale);
  const right = y.units * 10n ** BigInt(scale - y.scale);
  return left < right ? -1 : left > right ? 1 : 0;
}
__name(compareDecimalStrings, "compareDecimalStrings");
var moneyUnits = /* @__PURE__ */ __name((value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const units = Math.round(value * 1e8);
  if (!Number.isSafeInteger(units) || Math.abs(value - units / 1e8) > 1e-10) return null;
  return units;
}, "moneyUnits");
var integer = /* @__PURE__ */ __name((value) => Number.isSafeInteger(value) && value > 0, "integer");
function fail27(code) {
  throw new Error(code);
}
__name(fail27, "fail");
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
__name(deepFreeze, "deepFreeze");
function rows2(cursor) {
  if (!cursor || typeof cursor.toArray !== "function") fail27("DO_SQL_CURSOR_INVALID");
  return cursor.toArray();
}
__name(rows2, "rows");
function canonicalize(value, seen = /* @__PURE__ */ new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (!value || typeof value !== "object" || seen.has(value)) fail27("INVALID_PROPOSAL");
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => canonicalize(item, seen));
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) fail27("INVALID_PROPOSAL");
    const result = {};
    for (const key of Object.keys(value).sort()) {
      if (/api.?key|secret|passphrase|signature|authorization|cookie/i.test(key)) fail27("SENSITIVE_PROPOSAL_FIELD");
      const item = value[key];
      if (item === void 0 || typeof item === "function" || typeof item === "symbol") fail27("INVALID_PROPOSAL");
      result[key] = canonicalize(item, seen);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}
__name(canonicalize, "canonicalize");
async function sha256Hex(cryptoProvider, value) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") fail27("WEBCRYPTO_REQUIRED");
  const digest = await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
var OkxDemoExecutionLedger = class {
  static {
    __name(this, "OkxDemoExecutionLedger");
  }
  #approvalAuthority;
  constructor(ctx, { scopeId, cryptoProvider = globalThis.crypto, clock = /* @__PURE__ */ __name(() => Date.now(), "clock"), approvalAuthority } = {}) {
    if (!ctx?.storage?.sql?.exec || typeof ctx.storage.transactionSync !== "function") fail27("DO_SQLITE_TRANSACTION_SYNC_REQUIRED");
    if (!text4(scopeId) || scopeId.length > 128) fail27("INVALID_EXECUTION_SCOPE");
    if (typeof clock !== "function") fail27("INVALID_LEDGER_CLOCK");
    if (!approvalAuthority || typeof approvalAuthority !== "object") fail27("APPROVAL_AUTHORITY_REQUIRED");
    this.ctx = ctx;
    this.scopeId = scopeId;
    this.cryptoProvider = cryptoProvider;
    this.clock = clock;
    this.#approvalAuthority = approvalAuthority;
    const sql = ctx.storage.sql;
    const schema = [
      "CREATE TABLE IF NOT EXISTS okx_demo_execution_intents (intent_id TEXT PRIMARY KEY, scope_id TEXT NOT NULL, fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64), proposal_json TEXT NOT NULL, risk_snapshot_json TEXT NOT NULL, risk_policy_json TEXT NOT NULL, instrument_id TEXT NOT NULL, notional_usdt REAL NOT NULL CHECK(notional_usdt>0), reserved_notional_usdt REAL NOT NULL CHECK(reserved_notional_usdt>=0), client_order_id TEXT NOT NULL UNIQUE, algo_client_order_id TEXT NOT NULL UNIQUE, state TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, reviewer TEXT, approved_at INTEGER, rejected_at INTEGER, submission_claimed_at INTEGER, exchange_order_id TEXT, filled_size TEXT, protection_status TEXT NOT NULL DEFAULT 'UNVERIFIED', last_reconciled_at INTEGER, next_reconcile_at INTEGER)",
      "CREATE INDEX IF NOT EXISTS idx_okx_demo_execution_scope_state ON okx_demo_execution_intents(scope_id,state)",
      "CREATE TABLE IF NOT EXISTS okx_demo_execution_events (event_seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, intent_id TEXT NOT NULL, scope_id TEXT NOT NULL, event_type TEXT NOT NULL, occurred_at INTEGER NOT NULL, actor TEXT, fingerprint TEXT NOT NULL, details_json TEXT NOT NULL, FOREIGN KEY(intent_id) REFERENCES okx_demo_execution_intents(intent_id))",
      "CREATE INDEX IF NOT EXISTS idx_okx_demo_execution_events_intent ON okx_demo_execution_events(intent_id,event_seq)",
      "CREATE TABLE IF NOT EXISTS okx_demo_execution_reconciliations (observation_id TEXT PRIMARY KEY, intent_id TEXT NOT NULL, scope_id TEXT NOT NULL, observed_at INTEGER NOT NULL, state TEXT NOT NULL, fingerprint TEXT NOT NULL, observation_json TEXT NOT NULL, FOREIGN KEY(intent_id) REFERENCES okx_demo_execution_intents(intent_id))",
      "CREATE INDEX IF NOT EXISTS idx_okx_demo_execution_reconciliations_intent ON okx_demo_execution_reconciliations(intent_id,observed_at,observation_id)",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_execution_reconciliations_no_update BEFORE UPDATE ON okx_demo_execution_reconciliations BEGIN SELECT RAISE(ABORT,'execution reconciliations are append-only'); END",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_execution_reconciliations_no_delete BEFORE DELETE ON okx_demo_execution_reconciliations BEGIN SELECT RAISE(ABORT,'execution reconciliations are append-only'); END",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_execution_events_no_update BEFORE UPDATE ON okx_demo_execution_events BEGIN SELECT RAISE(ABORT,'execution events are append-only'); END",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_execution_events_no_delete BEFORE DELETE ON okx_demo_execution_events BEGIN SELECT RAISE(ABORT,'execution events are append-only'); END",
      "CREATE TABLE IF NOT EXISTS okx_demo_execution_freeze (scope_id TEXT PRIMARY KEY, frozen INTEGER NOT NULL CHECK(frozen IN (0,1)), reason TEXT, updated_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS okx_demo_execution_freeze_owners (scope_id TEXT NOT NULL, intent_id TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(scope_id,intent_id))",
      "CREATE TABLE IF NOT EXISTS okx_demo_strategy_risk_events (event_id TEXT PRIMARY KEY, scope_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK(event_type IN ('realized_pnl','equity_snapshot')), occurred_at INTEGER NOT NULL CHECK(occurred_at>=0), pnl_usdt REAL, equity_usdt REAL, source TEXT NOT NULL, source_ref TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}', UNIQUE(scope_id,event_type,source,source_ref), CHECK((event_type='realized_pnl' AND pnl_usdt IS NOT NULL AND equity_usdt IS NULL) OR (event_type='equity_snapshot' AND pnl_usdt IS NULL AND equity_usdt>0)))",
      "CREATE INDEX IF NOT EXISTS idx_okx_demo_strategy_risk_events_time ON okx_demo_strategy_risk_events(scope_id,event_type,occurred_at)",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_strategy_risk_events_no_update BEFORE UPDATE ON okx_demo_strategy_risk_events BEGIN SELECT RAISE(ABORT,'strategy risk ledger is append-only'); END",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_strategy_risk_events_no_delete BEFORE DELETE ON okx_demo_strategy_risk_events BEGIN SELECT RAISE(ABORT,'strategy risk ledger is append-only'); END",
      "CREATE TABLE IF NOT EXISTS okx_demo_strategy_import_streams (scope_id TEXT NOT NULL, stream_key TEXT NOT NULL, cursor_bill_id TEXT, complete INTEGER NOT NULL CHECK(complete IN (0,1)), updated_at INTEGER NOT NULL, pages_committed INTEGER NOT NULL DEFAULT 0, rows_committed INTEGER NOT NULL DEFAULT 0, baseline_high_water_bill_id TEXT, PRIMARY KEY(scope_id,stream_key))",
      "CREATE TABLE IF NOT EXISTS okx_demo_strategy_equity_baseline (scope_id TEXT PRIMARY KEY, baseline_id TEXT NOT NULL UNIQUE, occurred_at INTEGER NOT NULL, equity_usdt REAL NOT NULL CHECK(equity_usdt>0), source TEXT NOT NULL CHECK(source='OKX_DEMO_PRIVATE_REST'), source_ref TEXT NOT NULL)",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_strategy_equity_baseline_no_update BEFORE UPDATE ON okx_demo_strategy_equity_baseline BEGIN SELECT RAISE(ABORT,'strategy equity baseline is immutable'); END",
      "CREATE TRIGGER IF NOT EXISTS okx_demo_strategy_equity_baseline_no_delete BEFORE DELETE ON okx_demo_strategy_equity_baseline BEGIN SELECT RAISE(ABORT,'strategy equity baseline is immutable'); END"
    ];
    for (const statement of schema) sql.exec(statement);
    const importColumns = rows2(sql.exec("PRAGMA table_info(okx_demo_strategy_import_streams)"));
    if (!importColumns.some((column) => column.name === "baseline_high_water_bill_id")) sql.exec("ALTER TABLE okx_demo_strategy_import_streams ADD COLUMN baseline_high_water_bill_id TEXT");
    sql.exec("CREATE TABLE IF NOT EXISTS okx_demo_incremental_refresh_state (scope_id TEXT NOT NULL,stream_key TEXT NOT NULL,last_successful_high_water_bill_id TEXT NOT NULL,target_high_water_bill_id TEXT,in_progress_after_bill_id TEXT,cycle_max_bill_id TEXT,status TEXT NOT NULL CHECK(status IN ('RUNNING','COMPLETE','HISTORY_GAP')),cycle_started_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,pages_committed INTEGER NOT NULL DEFAULT 0,rows_committed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(scope_id,stream_key))");
    sql.exec("CREATE TABLE IF NOT EXISTS okx_demo_incremental_refresh_audit (audit_id INTEGER PRIMARY KEY AUTOINCREMENT,scope_id TEXT NOT NULL,stream_key TEXT NOT NULL,cursor_bill_id TEXT,target_high_water_bill_id TEXT NOT NULL,status TEXT NOT NULL,committed_at INTEGER NOT NULL,page_rows INTEGER NOT NULL,pages_committed INTEGER NOT NULL,rows_committed INTEGER NOT NULL)");
    sql.exec("CREATE TRIGGER IF NOT EXISTS okx_demo_incremental_refresh_audit_no_update BEFORE UPDATE ON okx_demo_incremental_refresh_audit BEGIN SELECT RAISE(ABORT,'incremental refresh audit is append-only'); END");
    sql.exec("CREATE TRIGGER IF NOT EXISTS okx_demo_incremental_refresh_audit_no_delete BEFORE DELETE ON okx_demo_incremental_refresh_audit BEGIN SELECT RAISE(ABORT,'incremental refresh audit is append-only'); END");
    sql.exec(
      "INSERT OR IGNORE INTO okx_demo_execution_freeze_owners(scope_id,intent_id,reason,created_at) SELECT i.scope_id,i.intent_id,'LEGACY_SCOPE_FREEZE',COALESCE(i.last_reconciled_at,i.created_at) FROM okx_demo_execution_intents i JOIN okx_demo_execution_freeze f ON f.scope_id=i.scope_id WHERE i.scope_id=? AND f.frozen=1 AND i.submission_claimed_at IS NOT NULL AND i.state IN (?,?,?,?,?,?,?,?,?)",
      this.scopeId,
      STATES.SUBMITTING,
      STATES.UNKNOWN,
      STATES.ACKNOWLEDGED,
      STATES.PARTIALLY_FILLED,
      STATES.PARTIALLY_FILLED_UNPROTECTED,
      STATES.PROTECTION_FAILED,
      STATES.FILLED,
      STATES.CANCELED,
      STATES.REJECTED
    );
    sql.exec(
      "DELETE FROM okx_demo_execution_freeze_owners WHERE scope_id=? AND EXISTS (SELECT 1 FROM okx_demo_execution_intents i WHERE i.scope_id=okx_demo_execution_freeze_owners.scope_id AND i.intent_id=okx_demo_execution_freeze_owners.intent_id AND i.submission_claimed_at IS NULL AND i.state IN (?,?,?,?))",
      this.scopeId,
      STATES.AWAITING_APPROVAL,
      STATES.APPROVED,
      STATES.REJECTED,
      STATES.EXPIRED
    );
  }
  #tx(operation) {
    return this.ctx.storage.transactionSync(() => operation(this.ctx.storage.sql));
  }
  #event(sql, { intentId, type, now, actor = null, fingerprint, details = {} }) {
    const eventId = this.cryptoProvider?.randomUUID?.();
    if (!text4(eventId)) fail27("SECURE_RANDOM_UNAVAILABLE");
    const json3 = JSON.stringify(details);
    if (new TextEncoder().encode(json3).byteLength > 4096) fail27("EVENT_DETAILS_TOO_LARGE");
    sql.exec(
      "INSERT INTO okx_demo_execution_events (event_id,intent_id,scope_id,event_type,occurred_at,actor,fingerprint,details_json) VALUES (?,?,?,?,?,?,?,?)",
      eventId,
      intentId,
      this.scopeId,
      type,
      now,
      actor,
      fingerprint,
      json3
    );
  }
  #intent(sql, intentId) {
    return rows2(sql.exec("SELECT * FROM okx_demo_execution_intents WHERE intent_id=? AND scope_id=?", intentId, this.scopeId))[0] || null;
  }
  #frozen(sql) {
    return rows2(sql.exec("SELECT frozen,reason FROM okx_demo_execution_freeze WHERE scope_id=?", this.scopeId))[0];
  }
  #recoverAbandoned(sql, now, timeoutMs) {
    const cutoff = now - timeoutMs;
    const abandoned = rows2(sql.exec(
      "SELECT intent_id,fingerprint FROM okx_demo_execution_intents WHERE scope_id=? AND state=? AND submission_claimed_at<=?",
      this.scopeId,
      STATES.SUBMITTING,
      cutoff
    ));
    for (const item of abandoned) {
      sql.exec(
        "UPDATE okx_demo_execution_intents SET state=?,next_reconcile_at=? WHERE intent_id=? AND state=?",
        STATES.UNKNOWN,
        now,
        item.intent_id,
        STATES.SUBMITTING
      );
      sql.exec(
        "INSERT INTO okx_demo_execution_freeze(scope_id,frozen,reason,updated_at) VALUES(?,1,?,?) ON CONFLICT(scope_id) DO UPDATE SET frozen=1,reason=CASE WHEN okx_demo_execution_freeze.frozen=1 AND okx_demo_execution_freeze.reason IS NOT NULL THEN okx_demo_execution_freeze.reason ELSE excluded.reason END,updated_at=excluded.updated_at",
        this.scopeId,
        "ABANDONED_SUBMISSION_RECOVERED_AS_UNKNOWN",
        now
      );
      sql.exec(
        "INSERT OR IGNORE INTO okx_demo_execution_freeze_owners(scope_id,intent_id,reason,created_at) VALUES(?,?,?,?)",
        this.scopeId,
        item.intent_id,
        "ABANDONED_SUBMISSION_RECOVERED_AS_UNKNOWN",
        now
      );
      this.#event(sql, {
        intentId: item.intent_id,
        type: "SUBMISSION_RECOVERED_AS_UNKNOWN",
        now,
        actor: "durable-restart-recovery",
        fingerprint: item.fingerprint,
        details: { reason: "submission_outcome_not_persisted_no_retry", scopeFrozen: true }
      });
    }
    return abandoned.length;
  }
  recoverAbandonedSubmissions({ now = this.clock(), timeoutMs = 15e3 } = {}) {
    if (!integer(now) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1e3) fail27("INVALID_SUBMISSION_RECOVERY_WINDOW");
    return this.#tx((sql) => this.#recoverAbandoned(sql, now, timeoutMs));
  }
  listReconciliationCandidates({ now = this.clock(), limit = 20, submissionTimeoutMs = 15e3 } = {}) {
    if (!integer(now) || !Number.isSafeInteger(limit) || limit < 1 || limit > 50 || !Number.isSafeInteger(submissionTimeoutMs) || submissionTimeoutMs < 1e3) fail27("INVALID_RECONCILIATION_BATCH");
    return this.#tx((sql) => {
      this.#expireDue(sql, now);
      this.#recoverAbandoned(sql, now, submissionTimeoutMs);
      return rows2(sql.exec(
        "SELECT intent_id,state,next_reconcile_at,reserved_notional_usdt FROM okx_demo_execution_intents WHERE scope_id=? AND state IN (?,?,?,?,?,?,?,?) AND (next_reconcile_at IS NULL OR next_reconcile_at<=?) AND (state NOT IN (?,?,?) OR reserved_notional_usdt>0 OR COALESCE((SELECT json_extract(r.observation_json,'$.positionNotionalUsdt') FROM okx_demo_execution_reconciliations r WHERE r.scope_id=okx_demo_execution_intents.scope_id AND r.intent_id=okx_demo_execution_intents.intent_id ORDER BY r.observed_at DESC,r.observation_id DESC LIMIT 1),0)>0 OR COALESCE((SELECT f.frozen FROM okx_demo_execution_freeze f WHERE f.scope_id=okx_demo_execution_intents.scope_id),0)=1) ORDER BY COALESCE(next_reconcile_at,0),created_at LIMIT ?",
        this.scopeId,
        "UNKNOWN",
        "ACKNOWLEDGED",
        "PARTIALLY_FILLED",
        "PARTIALLY_FILLED_UNPROTECTED",
        "PROTECTION_FAILED",
        "FILLED",
        "CANCELED",
        "REJECTED",
        now,
        "FILLED",
        "CANCELED",
        "REJECTED",
        limit
      )).map((row) => Object.freeze({
        intentId: row.intent_id,
        state: row.state,
        nextReconcileAt: row.next_reconcile_at,
        reservedNotionalUsdt: row.reserved_notional_usdt
      }));
    });
  }
  #expireDue(sql, now) {
    const due = rows2(sql.exec(
      "SELECT intent_id,fingerprint FROM okx_demo_execution_intents WHERE scope_id=? AND state IN (?,?) AND expires_at<=?",
      this.scopeId,
      STATES.AWAITING_APPROVAL,
      STATES.APPROVED,
      now
    ));
    for (const item of due) {
      sql.exec(
        "UPDATE okx_demo_execution_intents SET state=?,reserved_notional_usdt=0,next_reconcile_at=NULL WHERE intent_id=? AND state IN (?,?) AND expires_at<=?",
        STATES.EXPIRED,
        item.intent_id,
        STATES.AWAITING_APPROVAL,
        STATES.APPROVED,
        now
      );
      this.#event(sql, { intentId: item.intent_id, type: "EXPIRED", now, actor: "ledger-expiry", fingerprint: item.fingerprint });
    }
    return due.length;
  }
  async createIntent({ intentId, proposal, riskDecision, now = this.clock(), expiresAt } = {}) {
    if (!text4(intentId) || intentId.length > 128 || !integer(now) || !integer(expiresAt) || expiresAt <= now) fail27("INVALID_EXECUTION_INTENT");
    if (!riskDecision || riskDecision.approved !== true || !riskDecision.policy || !riskDecision.snapshot) fail27("RISK_APPROVAL_REQUIRED");
    const canonical = canonicalize(proposal);
    if (canonical.mode !== "demo" || canonical.product !== "SWAP" || canonical.marginMode !== "isolated" || canonical.orderType !== "limit" || canonical.accountScopeId !== this.scopeId || !text4(canonical.instrumentId) || !text4(canonical.clientOrderId) || !text4(canonical.algoClientOrderId) || !positive4(canonical.notionalUsdt) || !positiveDecimalString(canonical.contractValue) || !["long", "short"].includes(canonical.direction) || !["net_mode", "long_short_mode"].includes(canonical.positionMode) || canonical.posSide !== (canonical.positionMode === "net_mode" ? "net" : canonical.direction) || !text4(canonical.orderBodyJson)) fail27("INVALID_DEMO_PROPOSAL");
    let orderBody;
    try {
      orderBody = JSON.parse(canonical.orderBodyJson);
    } catch {
      fail27("INVALID_APPROVED_ORDER_BODY");
    }
    if (!orderBody || typeof orderBody !== "object" || Array.isArray(orderBody) || JSON.stringify(orderBody) !== canonical.orderBodyJson || orderBody.instId !== canonical.instrumentId || orderBody.tdMode !== "isolated" || orderBody.ordType !== "limit" || orderBody.clOrdId !== canonical.clientOrderId || orderBody.px !== canonical.px || orderBody.sz !== canonical.sz || orderBody.side !== (canonical.direction === "long" ? "buy" : "sell") || (canonical.positionMode === "long_short_mode" ? orderBody.posSide !== canonical.direction : orderBody.posSide !== void 0) || !Array.isArray(orderBody.attachAlgoOrds) || orderBody.attachAlgoOrds.length !== 1) fail27("INVALID_APPROVED_ORDER_BODY");
    const approvedAlgo = orderBody.attachAlgoOrds[0];
    if (!approvedAlgo || approvedAlgo.attachAlgoClOrdId !== canonical.algoClientOrderId || approvedAlgo.tpTriggerPx !== canonical.tpTriggerPx || approvedAlgo.slTriggerPx !== canonical.slTriggerPx || approvedAlgo.tpTriggerPxType !== "mark" || approvedAlgo.slTriggerPxType !== "mark" || approvedAlgo.tpOrdPx !== "-1" || approvedAlgo.slOrdPx !== "-1") fail27("INVALID_APPROVED_ORDER_PROTECTION");
    const proposalJson = JSON.stringify(canonical);
    const policy = canonicalize(riskDecision.policy), snapshot = canonicalize(riskDecision.snapshot);
    const riskMetrics = canonicalize(riskDecision.metrics ?? null);
    const fingerprintPayload = JSON.stringify(canonicalize({ proposal: canonical, riskPolicy: policy, riskSnapshot: snapshot, riskMetrics }));
    const fingerprint = await sha256Hex(this.cryptoProvider, fingerprintPayload);
    const riskSnapshotJson = JSON.stringify(snapshot), riskPolicyJson = JSON.stringify(policy);
    if (!positive4(policy.maxAggregateExposureUsdt) || !integer(policy.maxConcurrentPositions) || !integer(snapshot.observedAt) || now - snapshot.observedAt > (policy.maxSnapshotAgeMs ?? 15e3) || snapshot.observedAt > now || !Array.isArray(snapshot.openPositions)) fail27("RISK_SNAPSHOT_STALE_OR_INVALID");
    return this.#tx((sql) => {
      const ledgerNow = this.clock();
      if (!integer(ledgerNow)) fail27("INVALID_LEDGER_CLOCK");
      const committedAt = Math.max(now, ledgerNow);
      if (expiresAt <= committedAt) fail27("EXECUTION_INTENT_EXPIRED");
      if (committedAt - snapshot.observedAt > (policy.maxSnapshotAgeMs ?? 15e3) || snapshot.observedAt > committedAt) fail27("RISK_SNAPSHOT_STALE_OR_INVALID");
      this.#expireDue(sql, committedAt);
      if (this.#frozen(sql)?.frozen === 1) fail27("ACCOUNT_SCOPE_FROZEN");
      if (this.#intent(sql, intentId)) fail27("INTENT_ID_EXISTS");
      const open = snapshot.openPositions;
      let exposureUnits = 0;
      const instruments = /* @__PURE__ */ new Set();
      const reservedInstruments = /* @__PURE__ */ new Set();
      for (const p of open) {
        const positionUnits = moneyUnits(p?.notionalUsdt);
        if (!p || !text4(p.instrumentId) || positionUnits === null || positionUnits <= 0) fail27("INVALID_RECONCILED_POSITION");
        if (instruments.has(p.instrumentId)) fail27("DUPLICATE_RECONCILED_POSITION");
        instruments.add(p.instrumentId);
        exposureUnits += positionUnits;
      }
      const active = rows2(sql.exec(
        "SELECT instrument_id,reserved_notional_usdt FROM okx_demo_execution_intents WHERE scope_id=? AND state IN (" + RESERVED.map(() => "?").join(",") + ") AND reserved_notional_usdt>0",
        this.scopeId,
        ...RESERVED
      ));
      for (const r of active) {
        if (reservedInstruments.has(r.instrument_id)) fail27("DUPLICATE_RESERVED_INSTRUMENT");
        const reservedUnits = moneyUnits(r.reserved_notional_usdt);
        if (reservedUnits === null) fail27("INVALID_STORED_RESERVATION");
        instruments.add(r.instrument_id);
        reservedInstruments.add(r.instrument_id);
        exposureUnits += reservedUnits;
      }
      if (instruments.has(canonical.instrumentId)) fail27(reservedInstruments.has(canonical.instrumentId) ? "DUPLICATE_RESERVED_INSTRUMENT" : "DUPLICATE_OPEN_INSTRUMENT");
      if (instruments.size >= policy.maxConcurrentPositions) fail27("CONCURRENT_POSITION_LIMIT");
      const proposalUnits = moneyUnits(canonical.notionalUsdt), maxExposureUnits = moneyUnits(policy.maxAggregateExposureUsdt);
      if (proposalUnits === null || proposalUnits <= 0 || maxExposureUnits === null || exposureUnits + proposalUnits > maxExposureUnits) fail27("AGGREGATE_EXPOSURE_LIMIT");
      sql.exec(
        "INSERT INTO okx_demo_execution_intents (intent_id,scope_id,fingerprint,proposal_json,risk_snapshot_json,risk_policy_json,instrument_id,notional_usdt,reserved_notional_usdt,client_order_id,algo_client_order_id,state,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        intentId,
        this.scopeId,
        fingerprint,
        proposalJson,
        riskSnapshotJson,
        riskPolicyJson,
        canonical.instrumentId,
        canonical.notionalUsdt,
        canonical.notionalUsdt,
        canonical.clientOrderId,
        canonical.algoClientOrderId,
        STATES.AWAITING_APPROVAL,
        committedAt,
        expiresAt
      );
      this.#event(sql, { intentId, type: "AWAITING_APPROVAL", now: committedAt, fingerprint, details: { notionalUsdt: canonical.notionalUsdt, instrumentId: canonical.instrumentId } });
      return Object.freeze({ intentId, fingerprint, state: STATES.AWAITING_APPROVAL, expiresAt });
    });
  }
  approveIntent({ intentId, fingerprint, confirmationPhrase, reviewer, authority, now = this.clock() } = {}) {
    if (authority !== this.#approvalAuthority) fail27("APPROVAL_AUTHORITY_REQUIRED");
    if (!text4(intentId) || !text4(reviewer) || !integer(now) || !/^[a-f0-9]{64}$/.test(fingerprint || "")) fail27("INVALID_APPROVAL_REQUEST");
    return this.#tx((sql) => {
      this.#expireDue(sql, now);
      if (this.#frozen(sql)?.frozen === 1) fail27("ACCOUNT_SCOPE_FROZEN");
      const row = this.#intent(sql, intentId);
      if (!row) fail27("INTENT_NOT_FOUND");
      if (row.state === STATES.EXPIRED) return Object.freeze({ approved: false, reason: "APPROVAL_EXPIRED", intentId });
      if (row.state !== STATES.AWAITING_APPROVAL) fail27("INTENT_NOT_AWAITING_APPROVAL");
      if (row.fingerprint !== fingerprint || confirmationPhrase !== "APPROVE " + intentId) fail27("APPROVAL_FINGERPRINT_OR_PHRASE_MISMATCH");
      sql.exec(
        "UPDATE okx_demo_execution_intents SET state=?,reviewer=?,approved_at=? WHERE intent_id=? AND state=? AND expires_at>?",
        STATES.APPROVED,
        reviewer,
        now,
        intentId,
        STATES.AWAITING_APPROVAL,
        now
      );
      this.#event(sql, { intentId, type: "APPROVED", now, actor: reviewer, fingerprint });
      return Object.freeze({ approved: true, intentId, reviewer, approvedAt: now, fingerprint });
    });
  }
  rejectIntent({ intentId, fingerprint, confirmationPhrase, reviewer, authority, now = this.clock() } = {}) {
    if (authority !== this.#approvalAuthority) fail27("APPROVAL_AUTHORITY_REQUIRED");
    if (!text4(intentId) || !text4(reviewer) || !integer(now) || !/^[a-f0-9]{64}$/.test(fingerprint || "")) fail27("INVALID_REJECTION_REQUEST");
    return this.#tx((sql) => {
      this.#expireDue(sql, now);
      const row = this.#intent(sql, intentId);
      if (!row) fail27("INTENT_NOT_FOUND");
      if (row.state === STATES.EXPIRED) return Object.freeze({ rejected: false, reason: "APPROVAL_EXPIRED", intentId });
      if (row.state !== STATES.AWAITING_APPROVAL && row.state !== STATES.APPROVED) fail27("INTENT_NOT_REJECTABLE");
      if (now >= row.expires_at) fail27("APPROVAL_EXPIRED");
      if (row.fingerprint !== fingerprint || confirmationPhrase !== "REJECT " + intentId) fail27("REJECTION_FINGERPRINT_OR_PHRASE_MISMATCH");
      sql.exec(
        "UPDATE okx_demo_execution_intents SET state=?,reserved_notional_usdt=0,next_reconcile_at=NULL,reviewer=?,rejected_at=? WHERE intent_id=? AND state IN (?,?) AND expires_at>?",
        STATES.REJECTED,
        reviewer,
        now,
        intentId,
        STATES.AWAITING_APPROVAL,
        STATES.APPROVED,
        now
      );
      this.#event(sql, { intentId, type: "REJECTED", now, actor: reviewer, fingerprint, details: { reason: "human_reviewer_rejected" } });
      return Object.freeze({ rejected: true, intentId, reviewer, rejectedAt: now });
    });
  }
  claimSubmission({ intentId, fingerprint, reconciledState, policy, now = this.clock() } = {}) {
    if (!text4(intentId) || !/^[a-f0-9]{64}$/.test(fingerprint || "") || !integer(now) || !reconciledState || !policy || !integer(reconciledState.observedAt) || !Array.isArray(reconciledState.openPositions) || !positive4(policy.maxAggregateExposureUsdt) || !integer(policy.maxConcurrentPositions) || !Number.isSafeInteger(policy.maxSnapshotAgeMs) || policy.maxSnapshotAgeMs < 1) fail27("INVALID_SUBMISSION_CLAIM");
    return this.#tx((sql) => {
      this.#expireDue(sql, now);
      if (this.#frozen(sql)?.frozen === 1) fail27("ACCOUNT_SCOPE_FROZEN");
      const row = this.#intent(sql, intentId);
      if (!row) fail27("INTENT_NOT_FOUND");
      if (row.state === STATES.EXPIRED) return Object.freeze({ claimed: false, reason: "APPROVAL_EXPIRED", intentId });
      if (row.state !== STATES.APPROVED) fail27("INTENT_NOT_APPROVED");
      if (row.fingerprint !== fingerprint) fail27("SUBMISSION_FINGERPRINT_MISMATCH");
      if (now - reconciledState.observedAt > policy.maxSnapshotAgeMs || reconciledState.observedAt > now) fail27("RISK_SNAPSHOT_STALE");
      const latestReconciledSnapshot = rows2(sql.exec(
        "SELECT MAX(CAST(json_extract(observation_json,'$.accountSnapshotAt') AS INTEGER)) AS observed_at FROM okx_demo_execution_reconciliations WHERE scope_id=?",
        this.scopeId
      ))[0]?.observed_at;
      if (Number.isSafeInteger(latestReconciledSnapshot) && reconciledState.observedAt <= latestReconciledSnapshot) {
        fail27("RISK_SNAPSHOT_PRECEDES_LEDGER_RECONCILIATION");
      }
      const approvedPolicy = JSON.parse(row.risk_policy_json);
      if (JSON.stringify(canonicalize(policy)) !== JSON.stringify(approvedPolicy)) {
        fail27("RISK_POLICY_CHANGED_AFTER_APPROVAL");
      }
      let exposureUnits = 0;
      const instruments = /* @__PURE__ */ new Set();
      for (const p of reconciledState.openPositions) {
        const positionUnits = moneyUnits(p?.notionalUsdt);
        if (!p || !text4(p.instrumentId) || positionUnits === null || positionUnits <= 0) fail27("INVALID_RECONCILED_POSITION");
        if (instruments.has(p.instrumentId)) fail27("DUPLICATE_RECONCILED_POSITION");
        instruments.add(p.instrumentId);
        exposureUnits += positionUnits;
      }
      const active = rows2(sql.exec(
        "SELECT intent_id,instrument_id,reserved_notional_usdt FROM okx_demo_execution_intents WHERE scope_id=? AND state IN (" + RESERVED.map(() => "?").join(",") + ") AND reserved_notional_usdt>0",
        this.scopeId,
        ...RESERVED
      ));
      const reservedInstruments = /* @__PURE__ */ new Set();
      for (const r of active) {
        if (r.intent_id === intentId) continue;
        if (reservedInstruments.has(r.instrument_id)) fail27("DUPLICATE_RESERVED_INSTRUMENT");
        reservedInstruments.add(r.instrument_id);
        const reservedUnits = moneyUnits(r.reserved_notional_usdt);
        if (reservedUnits === null) fail27("INVALID_STORED_RESERVATION");
        instruments.add(r.instrument_id);
        exposureUnits += reservedUnits;
      }
      if (instruments.has(row.instrument_id)) fail27("DUPLICATE_OPEN_INSTRUMENT");
      if (instruments.size >= policy.maxConcurrentPositions) fail27("CONCURRENT_POSITION_LIMIT");
      const rowUnits = moneyUnits(row.notional_usdt), maxExposureUnits = moneyUnits(policy.maxAggregateExposureUsdt);
      if (rowUnits === null || maxExposureUnits === null || exposureUnits + rowUnits > maxExposureUnits) fail27("AGGREGATE_EXPOSURE_LIMIT");
      sql.exec(
        "UPDATE okx_demo_execution_intents SET state=?,submission_claimed_at=?,next_reconcile_at=? WHERE intent_id=? AND state=? AND fingerprint=?",
        STATES.SUBMITTING,
        now,
        now + 15e3,
        intentId,
        STATES.APPROVED,
        fingerprint
      );
      this.#event(sql, {
        intentId,
        type: "SUBMITTING",
        now,
        actor: "execution-coordinator",
        fingerprint,
        details: { reconciledAt: reconciledState.observedAt }
      });
      return Object.freeze({ claimed: true, intentId, fingerprint, state: STATES.SUBMITTING, clOrdId: row.client_order_id });
    });
  }
  recordSubmissionOutcome({ intentId, outcome, exchangeOrderId = null, now = this.clock() } = {}) {
    if (!text4(intentId) || !["ACKNOWLEDGED", "UNKNOWN"].includes(outcome) || !integer(now)) fail27("INVALID_SUBMISSION_OUTCOME");
    return this.#tx((sql) => {
      const row = this.#intent(sql, intentId);
      if (!row || row.state !== STATES.SUBMITTING) fail27("INTENT_NOT_SUBMITTING");
      if (outcome === "ACKNOWLEDGED" && !text4(exchangeOrderId)) fail27("EXCHANGE_ORDER_ID_REQUIRED");
      sql.exec(
        "UPDATE okx_demo_execution_intents SET state=?,exchange_order_id=?,next_reconcile_at=? WHERE intent_id=? AND state=?",
        outcome,
        exchangeOrderId,
        now + 1e3,
        intentId,
        STATES.SUBMITTING
      );
      this.#event(sql, {
        intentId,
        type: outcome,
        now,
        fingerprint: row.fingerprint,
        details: { exchangeOrderId: exchangeOrderId || null }
      });
      if (outcome === "UNKNOWN") {
        sql.exec(
          "INSERT INTO okx_demo_execution_freeze(scope_id,frozen,reason,updated_at) VALUES(?,1,?,?) ON CONFLICT(scope_id) DO UPDATE SET frozen=1,reason=CASE WHEN okx_demo_execution_freeze.frozen=1 AND okx_demo_execution_freeze.reason IS NOT NULL THEN okx_demo_execution_freeze.reason ELSE excluded.reason END,updated_at=excluded.updated_at",
          this.scopeId,
          "SUBMISSION_OUTCOME_UNKNOWN",
          now
        );
        sql.exec(
          "INSERT OR IGNORE INTO okx_demo_execution_freeze_owners(scope_id,intent_id,reason,created_at) VALUES(?,?,?,?)",
          this.scopeId,
          intentId,
          "SUBMISSION_OUTCOME_UNKNOWN",
          now
        );
      }
      return Object.freeze({ intentId, state: outcome, scopeFrozen: this.#frozen(sql)?.frozen === 1 });
    });
  }
  recordReconciliation({ intentId, observation, now = this.clock() } = {}) {
    const allowedStates = ["ACKNOWLEDGED", "PARTIALLY_FILLED", "FILLED", "CANCELED", "REJECTED", "PARTIALLY_FILLED_UNPROTECTED", "PROTECTION_FAILED"];
    const nonNegative2 = /* @__PURE__ */ __name((value) => typeof value === "number" && Number.isFinite(value) && value >= 0, "nonNegative");
    if (!text4(intentId) || !observation || observation.verified !== true || !allowedStates.includes(observation.state) || !integer(observation.observedAt) || !integer(observation.exchangeOrderUpdatedAt) || !integer(observation.accountSnapshotAt) || !integer(now) || observation.observedAt > now || observation.exchangeOrderUpdatedAt > now || observation.accountSnapshotAt > now || observation.positionReconciled === true && observation.accountSnapshotAt < observation.exchangeOrderUpdatedAt || typeof observation.protectionVerified !== "boolean" || typeof observation.positionReconciled !== "boolean" || typeof observation.parentTerminal !== "boolean" || !nonNegative2(observation.cumulativeFilledNotionalUsdt) || !nonNegative2(observation.remainingOrderNotionalUsdt) || !nonNegative2(observation.positionNotionalUsdt) || !nonNegative2(observation.reconciledFilledNotionalUsdt) || !nonNegativeDecimalString(observation.filledSize)) fail27("INVALID_RECONCILIATION_OBSERVATION");
    return this.#tx((sql) => {
      const row = this.#intent(sql, intentId);
      const reconcilable = ["UNKNOWN", "ACKNOWLEDGED", "PARTIALLY_FILLED", "PARTIALLY_FILLED_UNPROTECTED", "PROTECTION_FAILED", "FILLED", "CANCELED", "REJECTED"];
      if (!row || !reconcilable.includes(row.state)) fail27("INTENT_NOT_RECONCILABLE");
      const reconciliationPolicy = JSON.parse(row.risk_policy_json);
      const maxObservationAgeMs = reconciliationPolicy.maxSnapshotAgeMs ?? 15e3;
      if (!Number.isSafeInteger(maxObservationAgeMs) || maxObservationAgeMs < 1 || now - observation.accountSnapshotAt > maxObservationAgeMs) fail27("RECONCILIATION_OBSERVATION_STALE");
      if (row.last_reconciled_at !== null && row.last_reconciled_at !== void 0 && observation.observedAt <= row.last_reconciled_at) fail27("RECONCILIATION_TIME_REGRESSION");
      if (observation.clOrdId !== row.client_order_id) fail27("RECONCILIATION_CLIENT_ID_MISMATCH");
      const transitions = {
        UNKNOWN: allowedStates,
        ACKNOWLEDGED: ["ACKNOWLEDGED", "PARTIALLY_FILLED", "FILLED", "CANCELED", "REJECTED", "PROTECTION_FAILED"],
        PARTIALLY_FILLED: ["PARTIALLY_FILLED", "FILLED", "CANCELED", "PARTIALLY_FILLED_UNPROTECTED", "PROTECTION_FAILED"],
        PARTIALLY_FILLED_UNPROTECTED: ["PARTIALLY_FILLED_UNPROTECTED", "PARTIALLY_FILLED", "FILLED", "CANCELED", "PROTECTION_FAILED"],
        PROTECTION_FAILED: ["PROTECTION_FAILED", "PARTIALLY_FILLED", "FILLED", "CANCELED", "PARTIALLY_FILLED_UNPROTECTED"],
        FILLED: ["FILLED", "PROTECTION_FAILED"],
        CANCELED: ["CANCELED", "PROTECTION_FAILED"],
        REJECTED: ["REJECTED"]
      };
      if (!transitions[row.state]?.includes(observation.state)) fail27("INVALID_RECONCILIATION_TRANSITION");
      const cumulativeUnits = moneyUnits(observation.cumulativeFilledNotionalUsdt);
      const remainingUnits = moneyUnits(observation.remainingOrderNotionalUsdt);
      const positionUnits = moneyUnits(observation.positionNotionalUsdt);
      const reconciledFilledUnits = moneyUnits(observation.reconciledFilledNotionalUsdt);
      if (row.filled_size && compareDecimalStrings(observation.filledSize, row.filled_size) < 0) {
        fail27("CUMULATIVE_FILL_SIZE_REGRESSION");
      }
      const previousObservation = rows2(sql.exec(
        "SELECT observation_json FROM okx_demo_execution_reconciliations WHERE scope_id=? AND intent_id=? ORDER BY observed_at DESC,observation_id DESC LIMIT 1",
        this.scopeId,
        intentId
      ))[0];
      if (previousObservation) {
        const previous = JSON.parse(previousObservation.observation_json);
        if (observation.cumulativeFilledNotionalUsdt < previous.cumulativeFilledNotionalUsdt || observation.remainingOrderNotionalUsdt > previous.remainingOrderNotionalUsdt || observation.reconciledFilledNotionalUsdt < previous.reconciledFilledNotionalUsdt) {
          fail27("RECONCILIATION_EXPOSURE_REGRESSION");
        }
      }
      const approvedUnits = moneyUnits(row.notional_usdt);
      if (cumulativeUnits === null || remainingUnits === null || positionUnits === null || reconciledFilledUnits === null || approvedUnits === null || cumulativeUnits + remainingUnits > approvedUnits || reconciledFilledUnits > cumulativeUnits || observation.positionReconciled === true && reconciledFilledUnits !== cumulativeUnits) fail27("RECONCILIATION_NOTIONAL_MISMATCH");
      const cumulativeFilled = cumulativeUnits / 1e8;
      const remainingOrder = remainingUnits / 1e8;
      const positionNotional = positionUnits / 1e8;
      let next = observation.state;
      const hasExposure = cumulativeFilled > 0 || positionNotional > 0;
      if (["FILLED", "CANCELED", "REJECTED"].includes(next) && observation.parentTerminal !== true) {
        fail27("TERMINAL_PARENT_NOT_VERIFIED");
      }
      if (!["FILLED", "CANCELED", "REJECTED"].includes(next) && observation.parentTerminal === true) {
        fail27("NONTERMINAL_STATE_HAS_TERMINAL_PARENT");
      }
      if (["FILLED", "CANCELED", "REJECTED"].includes(next) && remainingUnits !== 0) {
        fail27("TERMINAL_ORDER_HAS_REMAINING_NOTIONAL");
      }
      if (next === "FILLED" && cumulativeUnits === 0) fail27("FILLED_ORDER_HAS_ZERO_FILL");
      if (next === "REJECTED" && hasExposure) fail27("REJECTED_ORDER_HAS_FILLED_EXPOSURE");
      if (next === "PARTIALLY_FILLED" && observation.protectionVerified !== true) {
        next = "PARTIALLY_FILLED_UNPROTECTED";
      }
      const verifiedFlatTerminal = observation.parentTerminal === true && observation.positionReconciled === true && positionNotional === 0;
      if (hasExposure && observation.protectionVerified !== true && !verifiedFlatTerminal && ["ACKNOWLEDGED", "FILLED", "CANCELED"].includes(next)) next = "PROTECTION_FAILED";
      const safeToUnfreeze = ["FILLED", "CANCELED", "REJECTED"].includes(next) && observation.parentTerminal === true && observation.positionReconciled === true && reconciledFilledUnits === cumulativeUnits && (positionNotional === 0 || observation.protectionVerified === true);
      const unreflectedUnits = Math.max(0, cumulativeUnits - reconciledFilledUnits);
      const reservation = (remainingUnits + unreflectedUnits) / 1e8;
      sql.exec(
        "UPDATE okx_demo_execution_intents SET state=?,filled_size=?,reserved_notional_usdt=?,protection_status=?,last_reconciled_at=?,next_reconcile_at=? WHERE intent_id=?",
        next,
        observation.filledSize,
        reservation,
        observation.protectionVerified ? "VERIFIED" : "UNVERIFIED",
        observation.observedAt,
        !["FILLED", "CANCELED", "REJECTED"].includes(next) || reservation > 0 || positionNotional > 0 || this.#frozen(sql)?.frozen === 1 ? now + 5e3 : null,
        intentId
      );
      if (["PARTIALLY_FILLED_UNPROTECTED", "PROTECTION_FAILED"].includes(next) || !safeToUnfreeze && ["PARTIALLY_FILLED_UNPROTECTED", "PROTECTION_FAILED"].includes(row.state)) {
        sql.exec(
          "INSERT INTO okx_demo_execution_freeze(scope_id,frozen,reason,updated_at) VALUES(?,1,?,?) ON CONFLICT(scope_id) DO UPDATE SET frozen=1,reason=CASE WHEN okx_demo_execution_freeze.frozen=1 AND okx_demo_execution_freeze.reason IS NOT NULL THEN okx_demo_execution_freeze.reason ELSE excluded.reason END,updated_at=excluded.updated_at",
          this.scopeId,
          next,
          now
        );
        sql.exec(
          "INSERT OR IGNORE INTO okx_demo_execution_freeze_owners(scope_id,intent_id,reason,created_at) VALUES(?,?,?,?)",
          this.scopeId,
          intentId,
          next,
          now
        );
      }
      const observationId = this.cryptoProvider?.randomUUID?.();
      if (!text4(observationId)) fail27("SECURE_RANDOM_UNAVAILABLE");
      const observationJson = JSON.stringify({
        clOrdId: observation.clOrdId,
        state: next,
        observedAt: observation.observedAt,
        exchangeOrderUpdatedAt: observation.exchangeOrderUpdatedAt,
        accountSnapshotAt: observation.accountSnapshotAt,
        filledSize: observation.filledSize,
        cumulativeFilledNotionalUsdt: cumulativeFilled,
        reconciledFilledNotionalUsdt: reconciledFilledUnits / 1e8,
        remainingOrderNotionalUsdt: remainingOrder,
        positionNotionalUsdt: positionNotional,
        positionReconciled: observation.positionReconciled,
        protectionVerified: observation.protectionVerified,
        parentTerminal: observation.parentTerminal
      });
      sql.exec(
        "INSERT INTO okx_demo_execution_reconciliations (observation_id,intent_id,scope_id,observed_at,state,fingerprint,observation_json) VALUES (?,?,?,?,?,?,?)",
        observationId,
        intentId,
        this.scopeId,
        observation.observedAt,
        next,
        row.fingerprint,
        observationJson
      );
      this.#event(sql, {
        intentId,
        type: "RECONCILED_" + next,
        now,
        actor: "read-only-exchange-observation",
        fingerprint: row.fingerprint,
        details: {
          observedAt: observation.observedAt,
          filledSize: observation.filledSize,
          cumulativeFilledNotionalUsdt: cumulativeFilled,
          remainingOrderNotionalUsdt: remainingOrder,
          positionNotionalUsdt: positionNotional,
          reconciledFilledNotionalUsdt: reconciledFilledUnits / 1e8,
          positionReconciled: observation.positionReconciled,
          protectionVerified: observation.protectionVerified
        }
      });
      if (safeToUnfreeze) {
        sql.exec("DELETE FROM okx_demo_execution_freeze_owners WHERE scope_id=? AND intent_id=?", this.scopeId, intentId);
        const remaining = rows2(sql.exec(
          "SELECT intent_id,state FROM okx_demo_execution_intents WHERE scope_id=? AND intent_id<>? AND (state IN (?,?,?,?,?,?,?,?) OR reserved_notional_usdt>0 OR COALESCE((SELECT json_extract(r.observation_json,'$.positionNotionalUsdt') FROM okx_demo_execution_reconciliations r WHERE r.scope_id=okx_demo_execution_intents.scope_id AND r.intent_id=okx_demo_execution_intents.intent_id ORDER BY r.observed_at DESC,r.observation_id DESC LIMIT 1),0)>0)",
          this.scopeId,
          intentId,
          STATES.AWAITING_APPROVAL,
          STATES.APPROVED,
          STATES.SUBMITTING,
          STATES.UNKNOWN,
          STATES.ACKNOWLEDGED,
          STATES.PARTIALLY_FILLED,
          STATES.PARTIALLY_FILLED_UNPROTECTED,
          STATES.PROTECTION_FAILED
        ));
        const freezeOwners = rows2(sql.exec("SELECT intent_id FROM okx_demo_execution_freeze_owners WHERE scope_id=?", this.scopeId));
        if (remaining.length === 0 && freezeOwners.length === 0) {
          sql.exec(
            "INSERT INTO okx_demo_execution_freeze(scope_id,frozen,reason,updated_at) VALUES(?,0,NULL,?) ON CONFLICT(scope_id) DO UPDATE SET frozen=0,reason=NULL,updated_at=excluded.updated_at",
            this.scopeId,
            now
          );
          sql.exec(
            "UPDATE okx_demo_execution_intents SET next_reconcile_at=NULL WHERE scope_id=? AND state IN (?,?) AND reserved_notional_usdt=0 AND COALESCE((SELECT json_extract(r.observation_json,'$.positionNotionalUsdt') FROM okx_demo_execution_reconciliations r WHERE r.scope_id=okx_demo_execution_intents.scope_id AND r.intent_id=okx_demo_execution_intents.intent_id ORDER BY r.observed_at DESC,r.observation_id DESC LIMIT 1),0)=0",
            this.scopeId,
            STATES.FILLED,
            STATES.CANCELED
          );
        }
      }
      return Object.freeze({ intentId, state: next, scopeFrozen: this.#frozen(sql)?.frozen === 1, reservedNotionalUsdt: reservation });
    });
  }
  deferReconciliation({ intentId, reason = "ORDER_LOOKUP_NOT_FOUND", now = this.clock(), retryAfterMs = 15e3 } = {}) {
    if (!text4(intentId) || typeof reason !== "string" || !/^[A-Z0-9_]{1,64}$/.test(reason) || !integer(now) || !Number.isSafeInteger(retryAfterMs) || retryAfterMs < 1e3 || retryAfterMs > 6e4) {
      fail27("INVALID_RECONCILIATION_DEFER");
    }
    return this.#tx((sql) => {
      const row = this.#intent(sql, intentId);
      if (!row || ![
        "UNKNOWN",
        "ACKNOWLEDGED",
        "PARTIALLY_FILLED",
        "PARTIALLY_FILLED_UNPROTECTED",
        "PROTECTION_FAILED",
        "FILLED",
        "CANCELED",
        "REJECTED"
      ].includes(row.state)) fail27("INTENT_NOT_RECONCILABLE");
      const next = now + retryAfterMs;
      sql.exec("UPDATE okx_demo_execution_intents SET next_reconcile_at=? WHERE intent_id=?", next, intentId);
      this.#event(sql, {
        intentId,
        type: "RECONCILIATION_DEFERRED",
        now,
        actor: "read-only-reconciler",
        fingerprint: row.fingerprint,
        details: { reason, retryAfterMs }
      });
      return Object.freeze({ intentId, nextReconcileAt: next });
    });
  }
  getNextReconciliationAt() {
    const now = this.clock();
    if (!integer(now)) fail27("INVALID_LEDGER_CLOCK");
    const row = rows2(this.ctx.storage.sql.exec(
      "SELECT MIN(CASE WHEN next_reconcile_at IS NULL THEN ? ELSE next_reconcile_at END) AS next_at FROM okx_demo_execution_intents WHERE scope_id=? AND state IN (?,?,?,?,?,?,?,?,?) AND (state NOT IN (?,?,?) OR reserved_notional_usdt>0 OR COALESCE((SELECT json_extract(r.observation_json,'$.positionNotionalUsdt') FROM okx_demo_execution_reconciliations r WHERE r.scope_id=okx_demo_execution_intents.scope_id AND r.intent_id=okx_demo_execution_intents.intent_id ORDER BY r.observed_at DESC,r.observation_id DESC LIMIT 1),0)>0 OR COALESCE((SELECT f.frozen FROM okx_demo_execution_freeze f WHERE f.scope_id=okx_demo_execution_intents.scope_id),0)=1 OR EXISTS(SELECT 1 FROM okx_demo_execution_freeze_owners o WHERE o.scope_id=okx_demo_execution_intents.scope_id AND o.intent_id=okx_demo_execution_intents.intent_id)) AND (next_reconcile_at IS NOT NULL OR state<>?)",
      now,
      this.scopeId,
      "SUBMITTING",
      "UNKNOWN",
      "ACKNOWLEDGED",
      "PARTIALLY_FILLED",
      "PARTIALLY_FILLED_UNPROTECTED",
      "PROTECTION_FAILED",
      "FILLED",
      "CANCELED",
      "REJECTED",
      "FILLED",
      "CANCELED",
      "REJECTED",
      "SUBMITTING"
    ))[0];
    return row?.next_at ?? null;
  }
  freezeScope({ intentId, reason, now = this.clock() } = {}) {
    if (!text4(intentId) || typeof reason !== "string" || !/^[A-Z0-9_]{1,64}$/.test(reason) || !integer(now)) {
      fail27("INVALID_SCOPE_FREEZE_REQUEST");
    }
    return this.#tx((sql) => {
      const row = this.#intent(sql, intentId);
      if (!row) fail27("INTENT_NOT_FOUND");
      sql.exec(
        "INSERT INTO okx_demo_execution_freeze(scope_id,frozen,reason,updated_at) VALUES(?,1,?,?) ON CONFLICT(scope_id) DO UPDATE SET frozen=1,reason=CASE WHEN okx_demo_execution_freeze.frozen=1 AND okx_demo_execution_freeze.reason IS NOT NULL THEN okx_demo_execution_freeze.reason ELSE excluded.reason END,updated_at=excluded.updated_at",
        this.scopeId,
        reason,
        now
      );
      sql.exec(
        "INSERT OR IGNORE INTO okx_demo_execution_freeze_owners(scope_id,intent_id,reason,created_at) VALUES(?,?,?,?)",
        this.scopeId,
        intentId,
        reason,
        now
      );
      sql.exec("UPDATE okx_demo_execution_intents SET next_reconcile_at=? WHERE intent_id=?", now + 5e3, intentId);
      this.#event(sql, { intentId, type: "SCOPE_FROZEN", now, actor: "execution-monitor", fingerprint: row.fingerprint, details: { reason } });
      return Object.freeze({ frozen: true, reason });
    });
  }
  getIntent(intentId) {
    if (!text4(intentId)) fail27("INVALID_INTENT_ID");
    const row = this.#intent(this.ctx.storage.sql, intentId);
    if (!row) return null;
    return Object.freeze({ ...row, proposal: deepFreeze(JSON.parse(row.proposal_json)), proposal_json: void 0 });
  }
  getEvents(intentId) {
    if (!text4(intentId)) fail27("INVALID_INTENT_ID");
    return rows2(this.ctx.storage.sql.exec(
      "SELECT event_id,intent_id,event_type,occurred_at,actor,fingerprint,details_json FROM okx_demo_execution_events WHERE scope_id=? AND intent_id=? ORDER BY event_seq",
      this.scopeId,
      intentId
    )).map((r) => ({ ...r, details: JSON.parse(r.details_json), details_json: void 0 }));
  }
  getReconciliations(intentId) {
    if (!text4(intentId)) fail27("INVALID_INTENT_ID");
    return rows2(this.ctx.storage.sql.exec(
      "SELECT observation_id,intent_id,observed_at,state,fingerprint,observation_json FROM okx_demo_execution_reconciliations WHERE scope_id=? AND intent_id=? ORDER BY observed_at,observation_id",
      this.scopeId,
      intentId
    )).map((r) => ({ ...r, observation: JSON.parse(r.observation_json), observation_json: void 0 }));
  }
  getFreeze() {
    const row = this.#frozen(this.ctx.storage.sql);
    return Object.freeze({ frozen: row?.frozen === 1, reason: row?.reason ?? null });
  }
  /**
   * Append-only, scope-isolated strategy PnL/equity ledger. Import cursors and
   * their rows commit atomically; Risk Engine refuses metrics until all four
   * OKX Demo fills/funding streams have completed their initial bounded scan.
   */
  commitRealizedPnlImportPage({ streamKey, events, cursorBillId, complete, committedAt, baselineHighWaterBillId } = {}) {
    const match = typeof streamKey === "string" && streamKey.match(/^okx_demo_(fills|funding):(BTC|ETH)-USDT-SWAP$/);
    if (!match || !Array.isArray(events) || events.length > 100 || !integer(committedAt) || typeof complete !== "boolean" || cursorBillId !== null && cursorBillId !== void 0 && (typeof cursorBillId !== "string" || !/^\d{1,24}$/.test(cursorBillId)) || events.length > 0 && !cursorBillId || baselineHighWaterBillId !== void 0 && (typeof baselineHighWaterBillId !== "string" || !/^\d{1,24}$/.test(baselineHighWaterBillId))) fail27("INVALID_STRATEGY_IMPORT_PAGE");
    const kind = match[1], instrumentId = match[2] + "-USDT-SWAP";
    const normalized = events.map((event) => {
      if (!event || event.source !== (kind === "fills" ? "okx_demo_fills" : "okx_demo_funding") || event.details?.instrumentId !== instrumentId || !text4(event.eventId) || !text4(event.sourceRef) || !integer(event.occurredAt) || event.occurredAt > committedAt || typeof event.pnlUsdt !== "number" || !Number.isFinite(event.pnlUsdt) || !event.details || typeof event.details !== "object" || Array.isArray(event.details)) fail27("STRATEGY_IMPORT_EVENT_INVALID");
      const details = JSON.stringify(event.details);
      if (new TextEncoder().encode(details).byteLength > 8192) fail27("STRATEGY_IMPORT_EVENT_TOO_LARGE");
      return { ...event, details };
    });
    const seen = /* @__PURE__ */ new Set();
    for (const event of normalized) {
      const key = event.source + "\0" + event.sourceRef;
      if (seen.has(key)) fail27("STRATEGY_IMPORT_DUPLICATE_SOURCE_REF");
      seen.add(key);
    }
    return this.#tx((sql) => {
      const prior = rows2(sql.exec("SELECT * FROM okx_demo_strategy_import_streams WHERE scope_id=? AND stream_key=?", this.scopeId, streamKey))[0];
      if (prior?.complete === 1) fail27("STRATEGY_IMPORT_STREAM_ALREADY_COMPLETE");
      if (prior?.baseline_high_water_bill_id && baselineHighWaterBillId !== void 0 && prior.baseline_high_water_bill_id !== baselineHighWaterBillId) fail27("STRATEGY_IMPORT_BASELINE_HIGH_WATER_IMMUTABLE");
      if (prior?.cursor_bill_id && cursorBillId && BigInt(cursorBillId) >= BigInt(prior.cursor_bill_id)) fail27("STRATEGY_IMPORT_CURSOR_NOT_ADVANCING");
      if (prior?.cursor_bill_id && cursorBillId === null && !complete) fail27("STRATEGY_IMPORT_CURSOR_REQUIRED");
      let appended = 0, duplicates = 0;
      for (const event of normalized) {
        const existing = rows2(sql.exec("SELECT event_id,occurred_at,pnl_usdt,details_json FROM okx_demo_strategy_risk_events WHERE scope_id=? AND event_type='realized_pnl' AND source=? AND source_ref=?", this.scopeId, event.source, event.sourceRef))[0];
        if (existing) {
          if (existing.event_id !== event.eventId || existing.occurred_at !== event.occurredAt || existing.pnl_usdt !== event.pnlUsdt || existing.details_json !== event.details) fail27("STRATEGY_IMPORT_EVENT_COLLISION");
          duplicates++;
          continue;
        }
        sql.exec(
          "INSERT INTO okx_demo_strategy_risk_events(event_id,scope_id,event_type,occurred_at,pnl_usdt,equity_usdt,source,source_ref,details_json) VALUES(?,?,'realized_pnl',?,?,NULL,?,?,?)",
          event.eventId,
          this.scopeId,
          event.occurredAt,
          event.pnlUsdt,
          event.source,
          event.sourceRef,
          event.details
        );
        appended++;
      }
      const effectiveCursorBillId = cursorBillId ?? prior?.cursor_bill_id ?? null;
      const pagesCommitted = (prior?.pages_committed ?? 0) + 1;
      const rowsCommitted = (prior?.rows_committed ?? 0) + appended;
      const effectiveBaselineHighWaterBillId = baselineHighWaterBillId ?? prior?.baseline_high_water_bill_id ?? (!prior && complete && events.length === 0 ? "0" : null);
      sql.exec(
        "INSERT INTO okx_demo_strategy_import_streams(scope_id,stream_key,cursor_bill_id,complete,updated_at,pages_committed,rows_committed,baseline_high_water_bill_id) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(scope_id,stream_key) DO UPDATE SET cursor_bill_id=excluded.cursor_bill_id,complete=excluded.complete,updated_at=excluded.updated_at,pages_committed=excluded.pages_committed,rows_committed=excluded.rows_committed,baseline_high_water_bill_id=COALESCE(okx_demo_strategy_import_streams.baseline_high_water_bill_id,excluded.baseline_high_water_bill_id)",
        this.scopeId,
        streamKey,
        effectiveCursorBillId,
        complete ? 1 : 0,
        committedAt,
        pagesCommitted,
        rowsCommitted,
        effectiveBaselineHighWaterBillId
      );
      return Object.freeze({ streamKey, appended, duplicates, complete, cursorBillId: effectiveCursorBillId, pagesCommitted, rowsCommitted });
    });
  }
  appendEquitySnapshot({ eventId, occurredAt, equityUsdt, source = "okx_demo_account_position_risk", sourceRef, details = {} } = {}) {
    if (!text4(eventId) || !integer(occurredAt) || typeof equityUsdt !== "number" || !Number.isFinite(equityUsdt) || equityUsdt <= 0 || source !== "okx_demo_account_position_risk" || !text4(sourceRef) || !details || typeof details !== "object" || Array.isArray(details) || details.currency !== "USDT" || details.accountingField !== "balData.USDT.eq" || details.totalEqIgnored !== true || !integer(details.accountSnapshotTimestamp) || !integer(details.observedAt) || details.observedAt !== occurredAt) fail27("INVALID_STRATEGY_EQUITY_SNAPSHOT");
    const json3 = JSON.stringify(details);
    if (new TextEncoder().encode(json3).byteLength > 8192) fail27("STRATEGY_EQUITY_DETAILS_TOO_LARGE");
    return this.#tx((sql) => {
      const prior = rows2(sql.exec("SELECT event_id,occurred_at,equity_usdt,details_json FROM okx_demo_strategy_risk_events WHERE scope_id=? AND event_type='equity_snapshot' AND source=? AND source_ref=?", this.scopeId, source, sourceRef))[0];
      if (prior) {
        if (prior.event_id !== eventId || prior.occurred_at !== occurredAt || prior.equity_usdt !== equityUsdt || prior.details_json !== json3) fail27("STRATEGY_EQUITY_SNAPSHOT_COLLISION");
        return Object.freeze({ appended: false, duplicate: true, eventId });
      }
      sql.exec(
        "INSERT INTO okx_demo_strategy_risk_events(event_id,scope_id,event_type,occurred_at,pnl_usdt,equity_usdt,source,source_ref,details_json) VALUES(?,?,'equity_snapshot',?,NULL,?,?,?,?)",
        eventId,
        this.scopeId,
        occurredAt,
        equityUsdt,
        source,
        sourceRef,
        json3
      );
      return Object.freeze({ appended: true, duplicate: false, eventId });
    });
  }
  recordInitialEquityBaseline({ baselineId, occurredAt, equityUsdt, source = "OKX_DEMO_PRIVATE_REST", sourceRef } = {}) {
    if (!text4(baselineId) || !integer(occurredAt) || typeof equityUsdt !== "number" || !Number.isFinite(equityUsdt) || equityUsdt <= 0 || source !== "OKX_DEMO_PRIVATE_REST" || !text4(sourceRef)) fail27("INVALID_STRATEGY_EQUITY_BASELINE");
    return this.#tx((sql) => {
      const prior = rows2(sql.exec("SELECT baseline_id,occurred_at,equity_usdt,source_ref FROM okx_demo_strategy_equity_baseline WHERE scope_id=?", this.scopeId))[0];
      if (prior) {
        if (prior.baseline_id !== baselineId || prior.occurred_at !== occurredAt || prior.equity_usdt !== equityUsdt || prior.source_ref !== sourceRef) fail27("STRATEGY_EQUITY_BASELINE_ALREADY_SET");
        return Object.freeze({ appended: false, duplicate: true, baselineId });
      }
      sql.exec(
        "INSERT INTO okx_demo_strategy_equity_baseline(scope_id,baseline_id,occurred_at,equity_usdt,source,source_ref) VALUES(?,?,?,?,?,?)",
        this.scopeId,
        baselineId,
        occurredAt,
        equityUsdt,
        source,
        sourceRef
      );
      return Object.freeze({ appended: true, duplicate: false, baselineId });
    });
  }
  getImportCheckpoint(streamKey) {
    if (typeof streamKey !== "string" || !/^okx_demo_(fills|funding):(BTC|ETH)-USDT-SWAP$/.test(streamKey)) fail27("INVALID_STRATEGY_IMPORT_STREAM_KEY");
    const row = rows2(this.ctx.storage.sql.exec("SELECT cursor_bill_id,complete,pages_committed,rows_committed,baseline_high_water_bill_id FROM okx_demo_strategy_import_streams WHERE scope_id=? AND stream_key=?", this.scopeId, streamKey))[0];
    return row ? Object.freeze({ streamKey, cursorBillId: row.cursor_bill_id, complete: row.complete === 1, pagesCommitted: row.pages_committed, rowsCommitted: row.rows_committed, baselineHighWaterBillId: row.baseline_high_water_bill_id ?? null }) : null;
  }
  backfillImportBaselineHighWater(streamKey, committedAt = this.clock()) {
    const match = typeof streamKey === "string" && streamKey.match(/^okx_demo_(fills|funding):(BTC|ETH)-USDT-SWAP$/);
    if (!match || !integer(committedAt)) fail27("INVALID_IMPORT_BASELINE_BACKFILL");
    return this.#tx((sql) => {
      const checkpoint = rows2(sql.exec("SELECT complete,cursor_bill_id,baseline_high_water_bill_id FROM okx_demo_strategy_import_streams WHERE scope_id=? AND stream_key=?", this.scopeId, streamKey))[0];
      if (!checkpoint || checkpoint.complete !== 1) fail27("IMPORT_BASELINE_BACKFILL_REQUIRES_COMPLETED_STREAM");
      if (checkpoint.baseline_high_water_bill_id) return Object.freeze({ streamKey, baselineHighWaterBillId: checkpoint.baseline_high_water_bill_id, backfilled: false });
      const baseline = checkpoint.cursor_bill_id ?? "0";
      if (!/^\d{1,24}$/.test(baseline)) fail27("IMPORT_BASELINE_BACKFILL_SOURCE_INVALID");
      sql.exec("UPDATE okx_demo_strategy_import_streams SET baseline_high_water_bill_id=? WHERE scope_id=? AND stream_key=? AND baseline_high_water_bill_id IS NULL", baseline, this.scopeId, streamKey);
      return Object.freeze({ streamKey, baselineHighWaterBillId: baseline, backfilled: true });
    });
  }
  getLatestEquitySnapshotAt() {
    const row = rows2(this.ctx.storage.sql.exec("SELECT occurred_at FROM okx_demo_strategy_risk_events WHERE scope_id=? AND event_type='equity_snapshot' ORDER BY occurred_at DESC,event_id DESC LIMIT 1", this.scopeId))[0];
    return row?.occurred_at ?? null;
  }
  getInitialEquityBaseline() {
    const row = rows2(this.ctx.storage.sql.exec("SELECT baseline_id,occurred_at,equity_usdt,source,source_ref FROM okx_demo_strategy_equity_baseline WHERE scope_id=?", this.scopeId))[0];
    return row ? Object.freeze({ baselineId: row.baseline_id, occurredAt: row.occurred_at, equityUsdt: row.equity_usdt, source: row.source, sourceRef: row.source_ref }) : null;
  }
  getStrategyImportStreams() {
    return rows2(this.ctx.storage.sql.exec("SELECT stream_key,cursor_bill_id,complete,updated_at,pages_committed,rows_committed FROM okx_demo_strategy_import_streams WHERE scope_id=? ORDER BY stream_key", this.scopeId)).map((row) => Object.freeze({ streamKey: row.stream_key, cursorBillId: row.cursor_bill_id, complete: row.complete === 1, updatedAt: row.updated_at, pagesCommitted: row.pages_committed, rowsCommitted: row.rows_committed }));
  }
  getIncrementalRefreshState(streamKey) {
    if (typeof streamKey !== "string" || !/^okx_demo_(fills|funding):(BTC|ETH)-USDT-SWAP$/.test(streamKey)) fail27("INVALID_INCREMENTAL_STREAM_KEY");
    const row = rows2(this.ctx.storage.sql.exec("SELECT * FROM okx_demo_incremental_refresh_state WHERE scope_id=? AND stream_key=?", this.scopeId, streamKey))[0];
    return row ? Object.freeze({
      streamKey: row.stream_key,
      lastSuccessfulHighWaterBillId: row.last_successful_high_water_bill_id,
      targetHighWaterBillId: row.target_high_water_bill_id,
      inProgressAfterBillId: row.in_progress_after_bill_id,
      cycleMaxBillId: row.cycle_max_bill_id,
      status: row.status,
      cycleStartedAt: row.cycle_started_at,
      updatedAt: row.updated_at,
      pagesCommitted: row.pages_committed,
      rowsCommitted: row.rows_committed,
      baselineHighWaterBillId: row.baseline_high_water_bill_id ?? null
    }) : null;
  }
  beginIncrementalRefresh(streamKey, committedAt = this.clock()) {
    if (typeof streamKey !== "string" || !/^okx_demo_(fills|funding):(BTC|ETH)-USDT-SWAP$/.test(streamKey) || !integer(committedAt)) fail27("INVALID_INCREMENTAL_REFRESH_START");
    return this.#tx((sql) => {
      const prior = rows2(sql.exec("SELECT * FROM okx_demo_incremental_refresh_state WHERE scope_id=? AND stream_key=?", this.scopeId, streamKey))[0];
      if (prior?.status === "HISTORY_GAP") fail27("INCREMENTAL_HISTORY_GAP_REQUIRES_OPERATOR_RECOVERY");
      if (prior?.status === "RUNNING") return this.getIncrementalRefreshState(streamKey);
      const checkpoint = this.getImportCheckpoint(streamKey);
      if (!checkpoint?.complete) fail27("INCREMENTAL_BASELINE_INCOMPLETE");
      const baseline = prior?.last_successful_high_water_bill_id ?? checkpoint.baselineHighWaterBillId;
      if (typeof baseline !== "string" || !/^\d{1,24}$/.test(baseline)) fail27("INCREMENTAL_BASELINE_HIGH_WATER_MISSING");
      sql.exec(
        "INSERT INTO okx_demo_incremental_refresh_state(scope_id,stream_key,last_successful_high_water_bill_id,target_high_water_bill_id,in_progress_after_bill_id,cycle_max_bill_id,status,cycle_started_at,updated_at,pages_committed,rows_committed) VALUES(?,?,?,?,NULL,NULL,'RUNNING',?,?,0,0) ON CONFLICT(scope_id,stream_key) DO UPDATE SET target_high_water_bill_id=excluded.target_high_water_bill_id,in_progress_after_bill_id=NULL,cycle_max_bill_id=NULL,status='RUNNING',cycle_started_at=excluded.cycle_started_at,updated_at=excluded.updated_at,pages_committed=0,rows_committed=0",
        this.scopeId,
        streamKey,
        prior?.last_successful_high_water_bill_id ?? baseline,
        baseline,
        committedAt,
        committedAt
      );
      return this.getIncrementalRefreshState(streamKey);
    });
  }
  commitIncrementalPnlRefreshPage({ streamKey, records, events, cursorBillId, status, committedAt, historyExhausted = false, pageLimit = 100 } = {}) {
    if (typeof streamKey !== "string" || !/^okx_demo_(fills|funding):(BTC|ETH)-USDT-SWAP$/.test(streamKey) || !Array.isArray(records) || !Array.isArray(events) || !["RUNNING", "COMPLETE", "HISTORY_GAP"].includes(status) || !integer(committedAt) || !Number.isSafeInteger(pageLimit) || pageLimit < 1 || pageLimit > 100 || records.length > pageLimit || typeof historyExhausted !== "boolean" || historyExhausted && records.length >= pageLimit)
      fail27("INVALID_INCREMENTAL_PNL_PAGE");
    const state = this.getIncrementalRefreshState(streamKey);
    if (!state || state.status !== "RUNNING" || !state.targetHighWaterBillId) fail27("INCREMENTAL_REFRESH_NOT_RUNNING");
    const ids = records.map((row) => row?.billId);
    let priorId;
    const seen = /* @__PURE__ */ new Set();
    for (const id of ids) {
      if (typeof id !== "string" || !/^\d{1,24}$/.test(id) || seen.has(id)) fail27("INCREMENTAL_PAGE_INVALID_BILL_ID");
      const value = BigInt(id);
      if (priorId !== void 0 && value >= priorId) fail27("INCREMENTAL_PAGE_ORDER_INVALID");
      if (state.inProgressAfterBillId !== null && state.inProgressAfterBillId !== void 0 && value >= BigInt(state.inProgressAfterBillId)) fail27("INCREMENTAL_CURSOR_NOT_ADVANCING");
      seen.add(id);
      priorId = value;
    }
    const oldest = ids.at(-1) ?? state.inProgressAfterBillId ?? null;
    if (ids.length && cursorBillId !== oldest) fail27("INCREMENTAL_CURSOR_MUST_MATCH_OLDEST_ROW");
    if (!ids.length && status === "RUNNING") fail27("INCREMENTAL_EMPTY_PAGE_CANNOT_RUN");
    const match = streamKey.match(/^okx_demo_(fills|funding):(BTC|ETH)-USDT-SWAP$/);
    const kind = match[1], instrument = match[2] + "-USDT-SWAP", source = "okx_demo_" + kind, pageIds = new Set(ids);
    for (const row of records) {
      if (!row || row.instType !== "SWAP" || row.instId !== instrument) fail27("INCREMENTAL_PNL_RECORD_STREAM_MISMATCH");
      if (kind === "funding" && (row.type !== "8" || row.ccy !== "USDT")) fail27("INCREMENTAL_FUNDING_RECORD_INVALID");
    }
    const expected = records.filter((row) => kind !== "funding" || ["173", "174"].includes(row.subType)).map((row) => row.billId);
    const actual = /* @__PURE__ */ new Set();
    for (const event of events) {
      const billId = typeof event?.sourceRef === "string" && event.sourceRef.startsWith(instrument + ":") ? event.sourceRef.slice(instrument.length + 1) : "";
      if (event?.source !== source || event.details?.instrumentId !== instrument || !pageIds.has(billId) || event.eventId !== source + ":" + instrument + ":" + billId || kind === "funding" && !["173", "174"].includes(event.details?.subtype) || actual.has(billId))
        fail27("INCREMENTAL_PNL_EVENT_STREAM_MISMATCH");
      actual.add(billId);
    }
    if (actual.size !== expected.length || expected.some((id) => !actual.has(id))) fail27("INCREMENTAL_PNL_EVENT_SET_INCOMPLETE");
    const reached = ids.includes(state.targetHighWaterBillId) || state.targetHighWaterBillId === "0" && historyExhausted && records.length < pageLimit;
    if (historyExhausted && state.targetHighWaterBillId !== "0") fail27("INCREMENTAL_HISTORY_EXHAUSTED_WITH_NONEMPTY_BASELINE");
    if (status === "COMPLETE" && !reached) fail27("INCREMENTAL_TARGET_NOT_REACHED");
    if (status === "RUNNING" && reached) fail27("INCREMENTAL_TARGET_REACHED_STATUS_MISMATCH");
    return this.#tx((sql) => {
      const current = rows2(sql.exec("SELECT * FROM okx_demo_incremental_refresh_state WHERE scope_id=? AND stream_key=?", this.scopeId, streamKey))[0];
      if (!current || current.status !== "RUNNING" || current.target_high_water_bill_id !== state.targetHighWaterBillId || current.in_progress_after_bill_id !== state.inProgressAfterBillId) fail27("INCREMENTAL_REFRESH_STATE_CHANGED");
      let appended = 0, duplicates = 0;
      for (const event of events) {
        const details = JSON.stringify(event.details);
        if (!text4(event.eventId) || !integer(event.occurredAt) || event.occurredAt > committedAt || typeof event.pnlUsdt !== "number" || !Number.isFinite(event.pnlUsdt) || new TextEncoder().encode(details).byteLength > 8192)
          fail27("INVALID_INCREMENTAL_PNL_EVENT");
        const existing = rows2(sql.exec("SELECT event_id,occurred_at,pnl_usdt,details_json FROM okx_demo_strategy_risk_events WHERE scope_id=? AND event_type='realized_pnl' AND source=? AND source_ref=?", this.scopeId, event.source, event.sourceRef))[0];
        if (existing) {
          if (existing.event_id !== event.eventId || existing.occurred_at !== event.occurredAt || existing.pnl_usdt !== event.pnlUsdt || existing.details_json !== details) fail27("STRATEGY_IMPORT_EVENT_COLLISION");
          duplicates++;
          continue;
        }
        sql.exec(
          "INSERT INTO okx_demo_strategy_risk_events(event_id,scope_id,event_type,occurred_at,pnl_usdt,equity_usdt,source,source_ref,details_json) VALUES(?,?,'realized_pnl',?,?,NULL,?,?,?)",
          event.eventId,
          this.scopeId,
          event.occurredAt,
          event.pnlUsdt,
          event.source,
          event.sourceRef,
          details
        );
        appended++;
      }
      const pages = current.pages_committed + 1, rowsCommitted = current.rows_committed + records.length;
      const cycleMax = current.cycle_max_bill_id ?? ids[0] ?? state.targetHighWaterBillId;
      const lastSuccessful = status === "COMPLETE" ? cycleMax : current.last_successful_high_water_bill_id;
      const freshnessAt = status === "COMPLETE" ? current.cycle_started_at : committedAt;
      sql.exec(
        "UPDATE okx_demo_incremental_refresh_state SET last_successful_high_water_bill_id=?,in_progress_after_bill_id=?,cycle_max_bill_id=?,status=?,updated_at=?,pages_committed=?,rows_committed=? WHERE scope_id=? AND stream_key=?",
        lastSuccessful,
        status === "COMPLETE" ? null : oldest,
        cycleMax,
        status,
        freshnessAt,
        pages,
        rowsCommitted,
        this.scopeId,
        streamKey
      );
      sql.exec(
        "INSERT INTO okx_demo_incremental_refresh_audit(scope_id,stream_key,cursor_bill_id,target_high_water_bill_id,status,committed_at,page_rows,pages_committed,rows_committed) VALUES(?,?,?,?,?,?,?,?,?)",
        this.scopeId,
        streamKey,
        oldest,
        state.targetHighWaterBillId,
        status,
        committedAt,
        records.length,
        pages,
        rowsCommitted
      );
      if (status === "COMPLETE") sql.exec("UPDATE okx_demo_strategy_import_streams SET updated_at=? WHERE scope_id=? AND stream_key=?", committedAt, this.scopeId, streamKey);
      return Object.freeze({ streamKey, status, pagesCommitted: pages, rowsCommitted, appended, duplicates, cursorBillId: oldest });
    });
  }
  getRiskMetrics({ now = this.clock(), maxSnapshotAgeMs = 3e4, maxPnlAgeMs = 3e5, dayStart, weekStart, initialEquityUsdt } = {}) {
    if (!integer(now) || !Number.isSafeInteger(maxSnapshotAgeMs) || maxSnapshotAgeMs < 0 || !Number.isSafeInteger(maxPnlAgeMs) || maxPnlAgeMs < 1 || dayStart !== void 0 && (!Number.isSafeInteger(dayStart) || dayStart < 0) || weekStart !== void 0 && (!Number.isSafeInteger(weekStart) || weekStart < 0) || initialEquityUsdt !== void 0 && !positive4(initialEquityUsdt)) fail27("INVALID_STRATEGY_RISK_WINDOW");
    const required = ["okx_demo_fills:BTC-USDT-SWAP", "okx_demo_fills:ETH-USDT-SWAP", "okx_demo_funding:BTC-USDT-SWAP", "okx_demo_funding:ETH-USDT-SWAP"];
    const streams = this.getStrategyImportStreams();
    if (!required.every((key) => streams.some((item) => item.streamKey === key && item.complete && item.updatedAt <= now))) fail27("STRATEGY_PNL_IMPORT_INCOMPLETE");
    if (!required.every((key) => {
      const item = streams.find((stream) => stream.streamKey === key);
      return Number.isSafeInteger(item?.updatedAt) && now - item.updatedAt <= maxPnlAgeMs;
    })) fail27("STRATEGY_PNL_IMPORT_STALE");
    const refreshes = required.map((key) => this.getIncrementalRefreshState(key));
    if (!refreshes.every((item) => item?.status === "COMPLETE" && Number.isSafeInteger(item.updatedAt) && item.updatedAt <= now)) fail27("STRATEGY_PNL_INCREMENTAL_INCOMPLETE");
    if (!refreshes.every((item) => now - item.updatedAt <= maxPnlAgeMs)) fail27("STRATEGY_PNL_INCREMENTAL_STALE");
    const sql = this.ctx.storage.sql;
    const baseline = rows2(sql.exec("SELECT occurred_at,equity_usdt FROM okx_demo_strategy_equity_baseline WHERE scope_id=?", this.scopeId))[0];
    if (!baseline) fail27("STRATEGY_EQUITY_BASELINE_REQUIRED");
    if (initialEquityUsdt !== void 0 && initialEquityUsdt !== baseline.equity_usdt) fail27("STRATEGY_RISK_POLICY_MISMATCH");
    if (dayStart === void 0 !== (weekStart === void 0)) fail27("STRATEGY_RISK_POLICY_MISMATCH");
    const latest = rows2(sql.exec("SELECT occurred_at,equity_usdt FROM okx_demo_strategy_risk_events WHERE scope_id=? AND event_type='equity_snapshot' ORDER BY occurred_at DESC,event_id DESC LIMIT 1", this.scopeId))[0];
    if (!latest) fail27("EQUITY_SNAPSHOT_REQUIRED");
    if (latest.occurred_at < baseline.occurred_at) fail27("EQUITY_SNAPSHOT_BEFORE_BASELINE");
    if (latest.occurred_at > now || now - latest.occurred_at > maxSnapshotAgeMs) fail27("EQUITY_SNAPSHOT_STALE");
    let effectiveDayStart = dayStart, effectiveWeekStart = weekStart;
    if (effectiveDayStart === void 0) {
      const offset = 7 * 60 * 60 * 1e3, localNow = now + offset;
      effectiveDayStart = Math.floor(localNow / 864e5) * 864e5 - offset;
      const weekday = new Date(localNow).getUTCDay(), daysSinceMonday = (weekday + 6) % 7;
      effectiveWeekStart = effectiveDayStart - daysSinceMonday * 864e5;
    }
    if (effectiveDayStart > now || effectiveWeekStart > effectiveDayStart) fail27("STRATEGY_RISK_POLICY_MISMATCH");
    const pnl = rows2(sql.exec(
      "SELECT COALESCE(SUM(CASE WHEN occurred_at>=? AND occurred_at<=? AND pnl_usdt<0 THEN -pnl_usdt ELSE 0 END),0) AS daily_loss,COALESCE(SUM(CASE WHEN occurred_at>=? AND occurred_at<=? AND pnl_usdt<0 THEN -pnl_usdt ELSE 0 END),0) AS weekly_loss FROM okx_demo_strategy_risk_events WHERE scope_id=? AND event_type='realized_pnl'",
      effectiveDayStart,
      now,
      effectiveWeekStart,
      now,
      this.scopeId
    ))[0];
    const snapshots = rows2(sql.exec("SELECT occurred_at,equity_usdt FROM okx_demo_strategy_risk_events WHERE scope_id=? AND event_type='equity_snapshot' AND occurred_at>=? AND occurred_at<=? ORDER BY occurred_at,event_id", this.scopeId, baseline.occurred_at, now));
    if (!snapshots.length) fail27("EQUITY_SNAPSHOT_REQUIRED");
    let peak = baseline.equity_usdt, maxDrawdown = 0;
    for (const item of snapshots) {
      peak = Math.max(peak, item.equity_usdt);
      maxDrawdown = Math.max(maxDrawdown, peak - item.equity_usdt);
    }
    const roundUsdt = /* @__PURE__ */ __name((value) => Math.round(value * 1e8) / 1e8, "roundUsdt");
    return Object.freeze({
      dailyRealizedLossUsdt: roundUsdt(pnl.daily_loss),
      weeklyRealizedLossUsdt: roundUsdt(pnl.weekly_loss),
      strategyDrawdownUsdt: roundUsdt(maxDrawdown),
      currentDrawdownUsdt: roundUsdt(Math.max(0, peak - latest.equity_usdt)),
      currentEquityUsdt: latest.equity_usdt,
      equitySnapshotAt: latest.occurred_at,
      initialEquityUsdt: baseline.equity_usdt,
      initialEquityAt: baseline.occurred_at,
      accountingTimeZone: "Asia/Ho_Chi_Minh",
      source: "OKX_DEMO_DURABLE_STRATEGY_LEDGER",
      readOnly: true
    });
  }
};

// src/okx-demo-position-snapshot-provider.js
var ALLOWED6 = /* @__PURE__ */ new Set(["BTC-USDT-SWAP", "ETH-USDT-SWAP"]);
function fail28(code) {
  throw new Error(code);
}
__name(fail28, "fail");
function trusted3(value) {
  return value && value.mode === "demo" && value.readOnly === true && value.source === "OKX_DEMO_PRIVATE_REST" && Array.isArray(value.data);
}
__name(trusted3, "trusted");
function positionSignature2(rows3) {
  const active = rows3.filter((row) => row && Number(row.pos) !== 0).map((row) => {
    if (!ALLOWED6.has(row.instId) || row.instType !== "SWAP") fail28("UNSUPPORTED_OPEN_POSITION");
    const pos = Number(row.pos);
    if (!Number.isFinite(pos) || !["net", "long", "short"].includes(row.posSide) || !["isolated", "cross"].includes(row.mgnMode)) fail28("POSITION_SNAPSHOT_INVALID");
    return { instId: row.instId, posSide: row.posSide, mgnMode: row.mgnMode, ccy: row.ccy ?? "", pos };
  });
  active.sort((a, b) => (a.instId + a.posSide).localeCompare(b.instId + b.posSide));
  if (new Set(active.map((x) => x.instId + "|" + x.posSide)).size !== active.length) fail28("DUPLICATE_POSITION_RECORD");
  return JSON.stringify(active);
}
__name(positionSignature2, "positionSignature");
function numeric3(value) {
  const result = Number(value);
  if (!Number.isFinite(result) || result <= 0) fail28("LEVERAGE_INFO_INVALID");
  return result;
}
__name(numeric3, "numeric");
function createOkxDemoPositionSnapshotProvider({
  mode,
  accountClient,
  publicClient,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  maxMarketDataAgeMs = 3e4,
  maxAccountSnapshotAgeMs = 5e3,
  maxLeverage = 2
} = {}) {
  if (mode !== "demo") fail28("DEMO_MODE_REQUIRED");
  if (!accountClient || !["getAccountPositionRisk", "getPositions", "getAccountConfig", "getLeverageInfo"].every((k) => typeof accountClient[k] === "function")) fail28("DEMO_ACCOUNT_CLIENT_REQUIRED");
  if (!publicClient || !["getInstrument", "getMarketSnapshot"].every((k) => typeof publicClient[k] === "function")) fail28("PUBLIC_MARKET_CLIENT_REQUIRED");
  if (typeof clock !== "function" || !Number.isSafeInteger(maxAccountSnapshotAgeMs) || maxAccountSnapshotAgeMs < 1 || !Number.isSafeInteger(maxMarketDataAgeMs) || maxMarketDataAgeMs < 1 || !Number.isFinite(maxLeverage) || maxLeverage < 1) fail28("INVALID_POSITION_SNAPSHOT_CONFIGURATION");
  return /* @__PURE__ */ __name(async function getPositionSnapshot() {
    const [accountPositionRisk, detailedPositions, accountConfig] = await Promise.all([
      accountClient.getAccountPositionRisk(),
      accountClient.getPositions(),
      accountClient.getAccountConfig()
    ]);
    if (!trusted3(accountPositionRisk) || accountPositionRisk.data.length !== 1 || !trusted3(detailedPositions) || !trusted3(accountConfig) || accountConfig.data.length !== 1) {
      fail28("UNTRUSTED_DEMO_ACCOUNT_RESPONSE");
    }
    const snapshot = accountPositionRisk.data[0], now = clock(), snapshotTimestamp = Number(snapshot.ts);
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(snapshotTimestamp) || snapshotTimestamp <= 0 || snapshotTimestamp > now || now - snapshotTimestamp > maxAccountSnapshotAgeMs) fail28("ACCOUNT_POSITION_SNAPSHOT_STALE");
    if (!Array.isArray(snapshot.balData) || !Array.isArray(snapshot.posData) || positionSignature2(snapshot.posData) !== positionSignature2(detailedPositions.data)) {
      fail28("ACCOUNT_POSITION_SNAPSHOT_MISMATCH");
    }
    const active = [...new Set(detailedPositions.data.filter((row) => row && Number(row.pos) !== 0).map((row) => row.instId))];
    const instruments = {}, marketSnapshots = {};
    await Promise.all(active.map(async (instId) => {
      const [instrument, marketSnapshot, leverage] = await Promise.all([
        publicClient.getInstrument(instId),
        publicClient.getMarketSnapshot(instId),
        accountClient.getLeverageInfo(instId)
      ]);
      if (!instrument || instrument.instrumentId !== instId || !marketSnapshot || marketSnapshot.source !== "OKX_PUBLIC_REST" || marketSnapshot.authenticated !== false || marketSnapshot.instrumentId !== instId || !trusted3(leverage) || !leverage.data.length) {
        fail28("UNTRUSTED_POSITION_MARKET_CONTEXT");
      }
      const rows3 = detailedPositions.data.filter((row) => row.instId === instId && Number(row.pos) !== 0);
      for (const pos of rows3) {
        const match = leverage.data.find((row) => row.instId === instId && row.mgnMode === "isolated" && row.posSide === pos.posSide);
        if (!match || numeric3(match.lever) !== numeric3(pos.lever)) fail28("LEVERAGE_CONFIGURATION_MISMATCH");
      }
      instruments[instId] = instrument;
      marketSnapshots[instId] = marketSnapshot;
    }));
    const balance = Object.freeze({ source: "OKX_DEMO_PRIVATE_REST", mode: "demo", readOnly: true, data: [{ details: snapshot.balData }] });
    const state = buildOkxDemoFuturesRiskState({
      mode,
      balance,
      positions: detailedPositions,
      accountConfig,
      instruments,
      marketSnapshots,
      now,
      maxMarketDataAgeMs,
      maxLeverage
    });
    return Object.freeze({
      ...state,
      accountSnapshotTimestamp: snapshotTimestamp,
      purpose: "RECONCILIATION_ONLY",
      riskEngineEligible: false
    });
  }, "getPositionSnapshot");
}
__name(createOkxDemoPositionSnapshotProvider, "createOkxDemoPositionSnapshotProvider");

// src/okx-demo-execution-monitor.js
function fail29(code) {
  throw new Error(code);
}
__name(fail29, "fail");
async function runOkxDemoExecutionMonitor({
  mode,
  ledger,
  reconciler,
  clock = /* @__PURE__ */ __name(() => Date.now(), "clock"),
  batchSize = 5,
  submissionTimeoutMs = 15e3
} = {}) {
  if (mode !== "demo") fail29("DEMO_MODE_REQUIRED");
  if (!ledger || typeof ledger.listReconciliationCandidates !== "function" || !reconciler || typeof reconciler.reconcileIntent !== "function" || typeof clock !== "function" || !Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10 || !Number.isSafeInteger(submissionTimeoutMs) || submissionTimeoutMs < 1e3) {
    fail29("INVALID_DEMO_EXECUTION_MONITOR");
  }
  const now = clock();
  if (!Number.isSafeInteger(now) || now <= 0) fail29("INVALID_MONITOR_CLOCK");
  const candidates = await ledger.listReconciliationCandidates({ now, limit: batchSize, submissionTimeoutMs });
  if (!Array.isArray(candidates) || candidates.length > batchSize) fail29("INVALID_DURABLE_RECONCILIATION_BATCH");
  const results = [];
  let firstFailure = null;
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.intentId !== "string" || !candidate.intentId.trim()) {
      results.push({ status: "ATTENTION_REQUIRED", reason: "INVALID_RECONCILIATION_CANDIDATE" });
      continue;
    }
    try {
      results.push(await reconciler.reconcileIntent(candidate.intentId));
    } catch (error) {
      if (firstFailure === null) firstFailure = error;
      results.push({ status: "ATTENTION_REQUIRED", intentId: candidate.intentId, reason: "RECONCILIATION_EXCEPTION" });
    }
  }
  if (firstFailure !== null) throw firstFailure;
  const attention = results.some((result) => result?.status === "ATTENTION_REQUIRED");
  return Object.freeze({
    status: attention ? "ATTENTION_REQUIRED" : results.length ? "RECONCILED" : "NOT_DUE",
    mode: "demo",
    readOnly: true,
    exchangeOrderWrites: false,
    checked: results.length,
    results: Object.freeze(results)
  });
}
__name(runOkxDemoExecutionMonitor, "runOkxDemoExecutionMonitor");

// src/okx-demo-execution-monitor-cron.js
function fail30(code) {
  throw new Error(code);
}
__name(fail30, "fail");
async function runOkxDemoExecutionMonitorCron(env, clock = () => Date.now(), ledgerOverride = null) {
  if (env?.OKX_DEMO_MODE !== "demo") fail30("DEMO_MODE_REQUIRED");
  if (!ledgerOverride && (!env.OKX_DEMO_EXECUTION_LEDGER || !env.OKX_DEMO_EXECUTION_SCOPE_ID)) {
    return Object.freeze({ status: "NOT_CONFIGURED", mode: "demo", readOnly: true, exchangeOrderWrites: false });
  }
  const now = clock();
  if (!Number.isSafeInteger(now) || now <= 0) fail30("INVALID_MONITOR_CLOCK");
  const ledger = ledgerOverride ?? getOkxDemoExecutionLedgerStub(env);
  const signer = createOkxDemoWebCryptoSigner({
    mode: "demo",
    readOnly: true,
    apiKey: env.OKX_DEMO_API_KEY,
    secretKey: env.OKX_DEMO_SECRET_KEY,
    passphrase: env.OKX_DEMO_PASSPHRASE,
    cryptoProvider: globalThis.crypto,
    clock
  });
  const accountClient = createOkxDemoWorkerAccountClient({
    mode: "demo",
    readOnly: true,
    signer,
    fetchImpl: globalThis.fetch,
    timeoutMs: 5e3
  });
  const publicClient = createOkxPublicSwapClient({ fetchImpl: globalThis.fetch, timeoutMs: 5e3 });
  const getRiskState = createOkxDemoPositionSnapshotProvider({
    mode: "demo",
    accountClient,
    publicClient,
    clock,
    maxAccountSnapshotAgeMs: 5e3,
    maxMarketDataAgeMs: 3e4,
    maxLeverage: 2
  });
  const reconciler = createOkxDemoOrderReconciler({
    mode: "demo",
    accountClient,
    getRiskState,
    ledger,
    clock,
    maxSnapshotAgeMs: 5e3
  });
  return runOkxDemoExecutionMonitor({
    mode: "demo",
    ledger,
    reconciler,
    clock,
    batchSize: 5,
    submissionTimeoutMs: 15e3
  });
}
__name(runOkxDemoExecutionMonitorCron, "runOkxDemoExecutionMonitorCron");

// src/okx-demo-execution-durable-object.js
function fail31(code) {
  throw new Error(code);
}
__name(fail31, "fail");
var validScope2 = /* @__PURE__ */ __name((value) => typeof value === "string" && value.trim().length > 0 && value.length <= 128, "validScope");
function createOkxDemoExecutionLedgerRpcClass(DurableObjectBase, LedgerClass = OkxDemoExecutionLedger, operationClock = () => Date.now()) {
  if (typeof DurableObjectBase !== "function" || typeof LedgerClass !== "function" || typeof operationClock !== "function") {
    fail31("INVALID_EXECUTION_DURABLE_OBJECT_CONFIGURATION");
  }
  return class OkxDemoExecutionLedgerRpc extends DurableObjectBase {
    static {
      __name(this, "OkxDemoExecutionLedgerRpc");
    }
    #approvalAuthority;
    #allowedReviewerSubjects;
    constructor(ctx, env) {
      super(ctx, env);
      const scopeId = env?.OKX_DEMO_EXECUTION_SCOPE_ID;
      if (!validScope2(scopeId)) fail31("INVALID_EXECUTION_SCOPE");
      this.ctx = ctx;
      this.env = env;
      this.#approvalAuthority = Object.freeze({ capability: "trusted-reviewer-boundary" });
      const allowedSubjects = typeof env?.GOOGLE_REVIEWER_SUBJECTS === "string" ? env.GOOGLE_REVIEWER_SUBJECTS.split(",").map((value) => value.trim()).filter(Boolean) : [];
      this.#allowedReviewerSubjects = new Set(allowedSubjects);
      this.ledger = new LedgerClass(ctx, { scopeId, cryptoProvider: globalThis.crypto, approvalAuthority: this.#approvalAuthority });
    }
    async #scheduleAlarm() {
      if (typeof this.ledger.getNextReconciliationAt !== "function" || typeof this.ctx?.storage?.setAlarm !== "function") return;
      const next = this.ledger.getNextReconciliationAt();
      if (Number.isSafeInteger(next)) {
        await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 1e3));
      } else if (typeof this.ctx.storage.deleteAlarm === "function") {
        await this.ctx.storage.deleteAlarm();
      }
    }
    async alarm() {
      try {
        await runOkxDemoExecutionMonitorCron(this.env, () => Date.now(), this.ledger);
      } catch {
        try {
          const now = Date.now();
          const due = this.ledger.listReconciliationCandidates({ now, limit: 10 });
          for (const candidate of due) {
            await this.ledger.freezeScope({ intentId: candidate.intentId, reason: "MONITOR_FAILED", now });
            await this.ledger.deferReconciliation({ intentId: candidate.intentId, reason: "MONITOR_FAILED", now, retryAfterMs: 3e4 });
          }
        } catch {
        }
      }
      await this.#scheduleAlarm();
    }
    async createIntent(input) {
      return this.ledger.createIntent(input);
    }
    async #verifiedReviewer(sessionSecret) {
      if (typeof sessionSecret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(sessionSecret)) {
        fail31("GOOGLE_REVIEWER_AUTHENTICATION_REQUIRED");
      }
      try {
        const digest = await globalThis.crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode("okx-google-reviewer-session:v1:" + sessionSecret)
        );
        const sessionHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        const session = await this.resolveReviewerSession({ sessionHash, now: Date.now() });
        if (!session || !this.#allowedReviewerSubjects.has(session.subject)) {
          fail31("GOOGLE_REVIEWER_AUTHENTICATION_REQUIRED");
        }
        return session.subject;
      } catch {
        fail31("GOOGLE_REVIEWER_AUTHENTICATION_REQUIRED");
      }
    }
    // The Durable Object independently resolves the opaque session and derives the allowlisted subject.
    async approveIntent(input) {
      const reviewer = await this.#verifiedReviewer(input?.sessionSecret);
      const { sessionSecret, ...safeInput } = input;
      return this.ledger.approveIntent({ ...safeInput, reviewer, authority: this.#approvalAuthority });
    }
    async rejectIntent(input) {
      const reviewer = await this.#verifiedReviewer(input?.sessionSecret);
      const { sessionSecret, ...safeInput } = input;
      return this.ledger.rejectIntent({ ...safeInput, reviewer, authority: this.#approvalAuthority });
    }
    #storageTransaction(callback, cleanupNow = Date.now()) {
      const storage = this.ctx?.storage;
      if (!storage?.sql || typeof storage.sql.exec !== "function" || typeof storage.transactionSync !== "function") {
        fail31("OAUTH_SESSION_STORAGE_REQUIRED");
      }
      storage.sql.exec(`CREATE TABLE IF NOT EXISTS okx_demo_oauth_transactions (
        state_hash TEXT PRIMARY KEY,
        cookie_hash TEXT NOT NULL,
        nonce TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )`);
      storage.sql.exec(`CREATE TABLE IF NOT EXISTS okx_demo_oauth_start_admission (
        bucket TEXT PRIMARY KEY,
        window_started_at INTEGER NOT NULL,
        request_count INTEGER NOT NULL
      )`);
      storage.sql.exec(`CREATE TABLE IF NOT EXISTS okx_demo_reviewer_sessions (
        session_hash TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        absolute_expires_at INTEGER NOT NULL,
        idle_expires_at INTEGER NOT NULL,
        revoked_at INTEGER
      )`);
      storage.sql.exec("CREATE INDEX IF NOT EXISTS idx_okx_demo_oauth_transactions_expires_at ON okx_demo_oauth_transactions(expires_at)");
      storage.sql.exec("CREATE INDEX IF NOT EXISTS idx_okx_demo_reviewer_sessions_absolute_expires_at ON okx_demo_reviewer_sessions(absolute_expires_at)");
      return storage.transactionSync(() => {
        const now = cleanupNow;
        storage.sql.exec(
          "DELETE FROM okx_demo_oauth_transactions WHERE rowid IN (SELECT rowid FROM okx_demo_oauth_transactions WHERE expires_at <= ? ORDER BY expires_at LIMIT 100)",
          now
        );
        storage.sql.exec(
          "DELETE FROM okx_demo_reviewer_sessions WHERE rowid IN (SELECT rowid FROM okx_demo_reviewer_sessions WHERE absolute_expires_at <= ? ORDER BY absolute_expires_at LIMIT 100)",
          now
        );
        return callback(storage.sql);
      });
    }
    async admitOAuthStart(input) {
      const value = input && typeof input === "object" ? input : {};
      const { now, bucket } = value;
      if (!Number.isSafeInteger(now) || now <= 0 || typeof bucket !== "string" || !/^[a-f0-9]{64}$/.test(bucket)) {
        fail31("INVALID_OAUTH_ADMISSION_INPUT");
      }
      const windowMs = 10 * 60 * 1e3;
      const limit = 5;
      const maxActiveBuckets = 1e3;
      return this.#storageTransaction((sql) => {
        sql.exec(
          "DELETE FROM okx_demo_oauth_start_admission WHERE bucket IN (SELECT bucket FROM okx_demo_oauth_start_admission WHERE window_started_at <= ? ORDER BY window_started_at LIMIT 25)",
          now - windowMs
        );
        const record = sql.exec(
          "SELECT window_started_at,request_count FROM okx_demo_oauth_start_admission WHERE bucket = ?",
          bucket
        ).toArray()[0];
        if (record && now < record.window_started_at + windowMs) {
          if (record.request_count >= limit) {
            return { allowed: false, retryAt: record.window_started_at + windowMs };
          }
          sql.exec(
            "UPDATE okx_demo_oauth_start_admission SET request_count = request_count + 1 WHERE bucket = ?",
            bucket
          );
          return { allowed: true, retryAt: record.window_started_at + windowMs };
        }
        const active = sql.exec(
          "SELECT COUNT(*) AS count, MIN(window_started_at) AS oldest FROM okx_demo_oauth_start_admission WHERE window_started_at > ?",
          now - windowMs
        ).toArray()[0] || {};
        if ((active.count || 0) >= maxActiveBuckets) {
          const retryAt = Number.isSafeInteger(active.oldest) ? active.oldest + windowMs : now + windowMs;
          return { allowed: false, retryAt };
        }
        sql.exec(
          "INSERT INTO okx_demo_oauth_start_admission (bucket,window_started_at,request_count) VALUES (?,?,1) ON CONFLICT(bucket) DO UPDATE SET window_started_at=excluded.window_started_at,request_count=1",
          bucket,
          now
        );
        return { allowed: true, retryAt: now + windowMs };
      }, now);
    }
    async createOAuthTransaction(input) {
      const value = input && typeof input === "object" ? input : {};
      const { stateHash, cookieHash, nonce, codeVerifier, redirectUri, expiresAt, now } = value;
      if (typeof stateHash !== "string" || !/^[a-f0-9]{64}$/.test(stateHash) || typeof cookieHash !== "string" || !/^[a-f0-9]{64}$/.test(cookieHash) || typeof nonce !== "string" || !/^[A-Za-z0-9._~-]{16,256}$/.test(nonce) || typeof codeVerifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier) || typeof redirectUri !== "string" || redirectUri.length > 2048 || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt - now > 10 * 60 * 1e3) {
        fail31("INVALID_OAUTH_TRANSACTION");
      }
      return this.#storageTransaction((sql) => {
        const existing = sql.exec(
          "SELECT expires_at FROM okx_demo_oauth_transactions WHERE state_hash = ?",
          stateHash
        ).toArray()[0];
        if (existing && existing.expires_at > now) fail31("OAUTH_TRANSACTION_ALREADY_EXISTS");
        sql.exec("DELETE FROM okx_demo_oauth_transactions WHERE state_hash = ?", stateHash);
        sql.exec(
          "INSERT INTO okx_demo_oauth_transactions (state_hash,cookie_hash,nonce,code_verifier,redirect_uri,expires_at) VALUES (?,?,?,?,?,?)",
          stateHash,
          cookieHash,
          nonce,
          codeVerifier,
          redirectUri,
          expiresAt
        );
        return { created: true };
      }, now);
    }
    async consumeOAuthTransaction(input) {
      const value = input && typeof input === "object" ? input : {};
      const { stateHash, cookieHash, now } = value;
      if (typeof stateHash !== "string" || !/^[a-f0-9]{64}$/.test(stateHash) || typeof cookieHash !== "string" || !/^[a-f0-9]{64}$/.test(cookieHash) || !Number.isSafeInteger(now)) fail31("INVALID_OAUTH_TRANSACTION_LOOKUP");
      return this.#storageTransaction((sql) => {
        const record = sql.exec(
          "SELECT state_hash,cookie_hash,nonce,code_verifier,redirect_uri,expires_at FROM okx_demo_oauth_transactions WHERE state_hash = ?",
          stateHash
        ).toArray()[0];
        if (!record || record.cookie_hash !== cookieHash) return null;
        if (!Number.isSafeInteger(record.expires_at) || now >= record.expires_at) {
          sql.exec("DELETE FROM okx_demo_oauth_transactions WHERE state_hash = ?", stateHash);
          return null;
        }
        sql.exec("DELETE FROM okx_demo_oauth_transactions WHERE state_hash = ?", stateHash);
        return {
          nonce: record.nonce,
          codeVerifier: record.code_verifier,
          redirectUri: record.redirect_uri,
          expiresAt: record.expires_at
        };
      }, now);
    }
    async createReviewerSession(input) {
      const value = input && typeof input === "object" ? input : {};
      const { sessionHash, subject, createdAt, absoluteExpiresAt, idleExpiresAt, now } = value;
      if (typeof sessionHash !== "string" || !/^[a-f0-9]{64}$/.test(sessionHash) || typeof subject !== "string" || !subject.trim() || subject.length > 256 || !this.#allowedReviewerSubjects.has(subject) || !Number.isSafeInteger(createdAt) || !Number.isSafeInteger(now) || createdAt !== now || !Number.isSafeInteger(absoluteExpiresAt) || absoluteExpiresAt <= now || absoluteExpiresAt - now > 12 * 60 * 60 * 1e3 || !Number.isSafeInteger(idleExpiresAt) || idleExpiresAt <= now || idleExpiresAt > absoluteExpiresAt) {
        fail31("INVALID_REVIEWER_SESSION");
      }
      return this.#storageTransaction((sql) => {
        const existing = sql.exec(
          "SELECT session_hash FROM okx_demo_reviewer_sessions WHERE session_hash = ?",
          sessionHash
        ).toArray()[0];
        if (existing) fail31("REVIEWER_SESSION_ALREADY_EXISTS");
        sql.exec(
          "INSERT INTO okx_demo_reviewer_sessions (session_hash,subject,created_at,absolute_expires_at,idle_expires_at,revoked_at) VALUES (?,?,?,?,?,NULL)",
          sessionHash,
          subject,
          createdAt,
          absoluteExpiresAt,
          idleExpiresAt
        );
        return { created: true };
      }, now);
    }
    async resolveReviewerSession(input) {
      const value = input && typeof input === "object" ? input : {};
      const { sessionHash, now } = value;
      if (typeof sessionHash !== "string" || !/^[a-f0-9]{64}$/.test(sessionHash) || !Number.isSafeInteger(now)) fail31("INVALID_REVIEWER_SESSION_LOOKUP");
      return this.#storageTransaction((sql) => {
        const record = sql.exec(
          "SELECT subject,created_at,absolute_expires_at,idle_expires_at,revoked_at FROM okx_demo_reviewer_sessions WHERE session_hash = ?",
          sessionHash
        ).toArray()[0];
        if (!record || record.revoked_at !== null || !this.#allowedReviewerSubjects.has(record.subject) || now >= record.idle_expires_at || now >= record.absolute_expires_at) return null;
        return {
          subject: record.subject,
          createdAt: record.created_at,
          absoluteExpiresAt: record.absolute_expires_at,
          idleExpiresAt: record.idle_expires_at
        };
      }, now);
    }
    async touchReviewerSession(input) {
      const value = input && typeof input === "object" ? input : {};
      const { sessionHash } = value;
      if (typeof sessionHash !== "string" || !/^[a-f0-9]{64}$/.test(sessionHash)) {
        fail31("INVALID_REVIEWER_SESSION_TOUCH");
      }
      const operationNow = operationClock();
      if (!Number.isSafeInteger(operationNow) || operationNow <= 0) fail31("INVALID_REVIEWER_SESSION_CLOCK");
      const proposedIdleExpiresAt = operationNow + 30 * 60 * 1e3;
      return this.#storageTransaction((sql) => {
        const record = sql.exec(
          "SELECT subject,created_at,absolute_expires_at,idle_expires_at,revoked_at FROM okx_demo_reviewer_sessions WHERE session_hash = ?",
          sessionHash
        ).toArray()[0];
        if (!record || record.revoked_at !== null || !this.#allowedReviewerSubjects.has(record.subject) || operationNow >= record.idle_expires_at || operationNow >= record.absolute_expires_at) return null;
        const nextIdleExpiresAt = Math.max(
          record.idle_expires_at,
          Math.min(proposedIdleExpiresAt, record.absolute_expires_at)
        );
        if (nextIdleExpiresAt <= operationNow) return null;
        sql.exec(
          "UPDATE okx_demo_reviewer_sessions SET idle_expires_at = ? WHERE session_hash = ?",
          nextIdleExpiresAt,
          sessionHash
        );
        return {
          subject: record.subject,
          createdAt: record.created_at,
          absoluteExpiresAt: record.absolute_expires_at,
          idleExpiresAt: nextIdleExpiresAt
        };
      }, operationNow);
    }
    async revokeReviewerSession(input) {
      const value = input && typeof input === "object" ? input : {};
      const { sessionHash, now } = value;
      if (typeof sessionHash !== "string" || !/^[a-f0-9]{64}$/.test(sessionHash) || !Number.isSafeInteger(now)) fail31("INVALID_REVIEWER_SESSION_REVOCATION");
      return this.#storageTransaction((sql) => {
        const record = sql.exec(
          "SELECT revoked_at FROM okx_demo_reviewer_sessions WHERE session_hash = ?",
          sessionHash
        ).toArray()[0];
        if (!record) return { revoked: false };
        if (record.revoked_at === null) {
          sql.exec("UPDATE okx_demo_reviewer_sessions SET revoked_at = ? WHERE session_hash = ?", now, sessionHash);
        }
        return { revoked: true };
      }, now);
    }
    async claimSubmission(input) {
      const result = await this.ledger.claimSubmission(input);
      await this.#scheduleAlarm();
      return result;
    }
    async recordSubmissionOutcome(input) {
      const result = await this.ledger.recordSubmissionOutcome(input);
      await this.#scheduleAlarm();
      return result;
    }
    async recordReconciliation(input) {
      const result = await this.ledger.recordReconciliation(input);
      await this.#scheduleAlarm();
      return result;
    }
    async freezeScope(input) {
      const result = await this.ledger.freezeScope(input);
      await this.#scheduleAlarm();
      return result;
    }
    async deferReconciliation(input) {
      const result = await this.ledger.deferReconciliation(input);
      await this.#scheduleAlarm();
      return result;
    }
    async recoverAbandonedSubmissions(input) {
      const result = await this.ledger.recoverAbandonedSubmissions(input);
      await this.#scheduleAlarm();
      return result;
    }
    async listReconciliationCandidates(input) {
      const result = await this.ledger.listReconciliationCandidates(input);
      await this.#scheduleAlarm();
      return result;
    }
    async getIntent(intentId) {
      return this.ledger.getIntent(intentId);
    }
    async getEvents(intentId) {
      return this.ledger.getEvents(intentId);
    }
    async getReconciliations(intentId) {
      return this.ledger.getReconciliations(intentId);
    }
    async commitRealizedPnlImportPage(input) {
      return this.ledger.commitRealizedPnlImportPage(input);
    }
    async appendEquitySnapshot(input) {
      return this.ledger.appendEquitySnapshot(input);
    }
    async recordInitialEquityBaseline(input) {
      return this.ledger.recordInitialEquityBaseline(input);
    }
    async getInitialEquityBaseline() {
      return this.ledger.getInitialEquityBaseline();
    }
    async getLatestEquitySnapshotAt() {
      return this.ledger.getLatestEquitySnapshotAt();
    }
    async getImportCheckpoint(streamKey) {
      return this.ledger.getImportCheckpoint(streamKey);
    }
    async backfillImportBaselineHighWater(streamKey, committedAt) {
      return this.ledger.backfillImportBaselineHighWater(streamKey, committedAt);
    }
    async getStrategyImportStreams() {
      return this.ledger.getStrategyImportStreams();
    }
    async beginIncrementalRefresh(streamKey, committedAt) {
      return this.ledger.beginIncrementalRefresh(streamKey, committedAt);
    }
    async getIncrementalRefreshState(streamKey) {
      return this.ledger.getIncrementalRefreshState(streamKey);
    }
    async commitIncrementalPnlRefreshPage(input) {
      return this.ledger.commitIncrementalPnlRefreshPage(input);
    }
    async getRiskMetrics(input) {
      return this.ledger.getRiskMetrics(input);
    }
    async getFreeze() {
      return this.ledger.getFreeze();
    }
  };
}
__name(createOkxDemoExecutionLedgerRpcClass, "createOkxDemoExecutionLedgerRpcClass");

// src/okx-demo-worker-cloudflare.js
var OkxDemoSnapshotLedger2 = createOkxDemoSnapshotLedgerRpcClass(DurableObject);
var OkxDemoExecutionLedger2 = createOkxDemoExecutionLedgerRpcClass(DurableObject);
var okx_demo_worker_cloudflare_default = okx_demo_worker_default;
export {
  OkxDemoExecutionLedger2 as OkxDemoExecutionLedger,
  OkxDemoSnapshotLedger2 as OkxDemoSnapshotLedger,
  okx_demo_worker_cloudflare_default as default
};
//# sourceMappingURL=okx-demo-worker-cloudflare.js.map