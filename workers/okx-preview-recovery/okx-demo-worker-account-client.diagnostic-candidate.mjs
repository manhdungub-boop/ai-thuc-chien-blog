// Minimal helpers required to run the recovered account-client module in isolation.
function __name(fn) { return fn; }
function fail2(code) { throw new Error(code); }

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


export { createOkxDemoWorkerAccountClient };
