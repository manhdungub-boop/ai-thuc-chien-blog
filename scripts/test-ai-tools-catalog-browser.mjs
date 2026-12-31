import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";

const pagePath = "preview-output/ngan-hang-ai.html";
const catalogPath = "preview-output/data/ai-tools.json";
const html = fs.readFileSync(pagePath, "utf8");
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
const activeTools = catalog.tools.filter(t => t && t.status === "active");
const needsReview = catalog.tools.filter(t => t.verification_status === "needs_review");
const activeNeedsReview = activeTools.filter(t => t.verification_status === "needs_review");
const newIds = ["google-adk", "anythingllm", "opencode", "comfyui", "qdrant", "whisper-cpp", "mlflow", "pydantic-ai", "haystack", "elevenlabs", "embeddinggemma-2", "google-ai-edge-gallery", "gemini-4-hydrogen", "pocketpal-ai", "draw-things", "opentelemetry-collector", "garak", "temporal", "langgraph"];
const expandedIds = ["invideo", "heygen", "metricool", "vidiq", "higgsfield"];
const searchNames = [
  ["langfuse", "Langfuse"], ["google-adk", "Google ADK"], ["anythingllm", "AnythingLLM"], ["opencode", "OpenCode"], ["comfyui", "ComfyUI"],
  ["qdrant", "Qdrant"], ["whisper-cpp", "whisper.cpp"], ["mlflow", "MLflow"],
  ["pydantic-ai", "Pydantic AI"], ["haystack", "Haystack"], ["elevenlabs", "ElevenLabs"],
  ["embeddinggemma-2", "EmbeddingGemma 2"], ["google-ai-edge-gallery", "Google AI Edge Gallery"],
  ["gemini-4-hydrogen", "Gemini 4 Hydrogen"], ["pocketpal-ai", "PocketPal AI"], ["draw-things", "Draw Things"],
  ["invideo", "InVideo"], ["heygen", "HeyGen"],
  ["metricool", "Metricool"], ["vidiq", "vidIQ"], ["higgsfield", "Higgsfield"],
  ["amazon-bedrock", "Amazon Bedrock"], ["amazon-bedrock-agentcore", "Amazon Bedrock AgentCore"],
  ["cline", "Cline"], ["jan", "Jan"], ["librechat", "LibreChat"], ["browser-use", "Browser Use"], ["open-webui", "Open WebUI"], ["ragas", "Ragas"], ["promptfoo", "Promptfoo"], ["opentelemetry", "OpenTelemetry"], ["mcp-inspector", "MCP Inspector"], ["opentelemetry-collector", "OpenTelemetry Collector"], ["garak", "Garak"], ["temporal", "Temporal"], ["langgraph", "LangGraph"]
].filter(([id]) => catalog.tools.some(tool => tool.id === id)).map(([, name]) => name);
const expectedActiveByTotal = new Map([[62, 61], [61, 60], [36, 35], [39, 38], [44, 43], [46, 45], [49, 48], [51, 50], [52, 51], [53, 52], [54, 53], [56, 55], [57, 56], [58, 57], [59, 58], [60, 59]]);
const expectedActive = expectedActiveByTotal.get(catalog.tools.length);

assert.ok(expectedActive !== undefined, `catalog total ${catalog.tools.length} is not an approved baseline (36), reconciled catalog (39), expanded catalog (44), verified update (46), local-AI expansion (49), or browser-agent expansion (51), or RAG expansion (52), or Promptfoo security expansion (53), or OpenTelemetry observability expansion (54), or MCP Inspector security-testing expansion (57), or OpenTelemetry Collector expansion (58), or Garak red-team expansion (59), or Temporal durable-execution expansion (60) or LangGraph stateful-agent expansion (61), Pydantic AI production-agent verification update (61), or Google ADK agent-framework expansion (62)`);
assert.equal(activeTools.length, expectedActive, "public AI Bank active count must match the approved catalog baseline; deprecated Flowise stays hidden");
assert.deepEqual(needsReview.map(t => t.id).sort(), [], "all active catalog records have verified editorial status");
assert.equal(activeNeedsReview.length, 0, "no active record should remain in the needs-review filter");
for (const id of newIds) {
  const tool = catalog.tools.find(t => t.id === id);
  if (catalog.tools.length === 39 && !["pocketpal-ai", "draw-things"].includes(id)) assert.ok(tool, `${id} must exist in the reconciled catalog`);
  if (catalog.tools.length === 46 && !["cline", "jan", "librechat"].includes(id)) assert.ok(tool, `${id} must exist in the verified 46-record catalog`);
  if (catalog.tools.length === 49) assert.ok(tool, `${id} must exist in the verified 49-record catalog`);
  if (tool) {
    assert.equal(tool.status, "active", `${id} must be active`);
    assert.equal(tool.verification_status, "verified", `${id} must pass editorial/source review`);
  }
}
if (catalog.tools.length === 52) {
  for (const id of ["ragas", "haystack"]) {
    const tool = catalog.tools.find(t => t.id === id);
    assert.ok(tool, `${id} must exist in the verified 52-record catalog`);
    assert.equal(tool.status, "active", `${id} must be active`);
    assert.equal(tool.verification_status, "verified", `${id} must be source-verified`);
  }
}
if (catalog.tools.length === 53) {
  for (const id of ["promptfoo", "ragas", "haystack"]) {
    const tool = catalog.tools.find(t => t.id === id);
    assert.ok(tool, `${id} must exist in the verified 53-record catalog`);
    assert.equal(tool.status, "active", `${id} must be active`);
    assert.equal(tool.verification_status, "verified", `${id} must be source-verified`);
  }
}
if (catalog.tools.length === 54) {
  const tool = catalog.tools.find(t => t.id === "opentelemetry");
  assert.ok(tool, "opentelemetry must exist in the verified 54-record catalog");
  assert.equal(tool.status, "active", "opentelemetry must be active");
  assert.equal(tool.verification_status, "verified", "opentelemetry must be source-verified");
}
if (catalog.tools.length === 57) {
  const tool = catalog.tools.find(t => t.id === "mcp-inspector");
  assert.ok(tool, "mcp-inspector must exist in the verified 57-record catalog");
  assert.equal(tool.status, "active", "mcp-inspector must be active");
  assert.equal(tool.verification_status, "verified", "mcp-inspector must be source-verified");
}
if (catalog.tools.length === 58) {
  const tool = catalog.tools.find(t => t.id === "opentelemetry-collector");
  assert.ok(tool, "opentelemetry-collector must exist in the verified 58-record catalog");
  assert.equal(tool.status, "active", "opentelemetry-collector must be active");
  assert.equal(tool.verification_status, "verified", "opentelemetry-collector must be source-verified");
  assert.equal(tool.pricing_status, "verified_free", "OpenTelemetry Collector software license must remain verified free");
}
if (catalog.tools.length === 59) {
  const tool = catalog.tools.find(t => t.id === "garak");
  assert.ok(tool, "garak must exist in the verified 59-record catalog");
  assert.equal(tool.status, "active", "garak must be active");
  assert.equal(tool.verification_status, "verified", "garak must be source-verified");
  assert.equal(tool.pricing_model, "free", "Garak software must be recorded as free/open-source");
  assert.equal(tool.pricing_status, "verified_free", "Garak software must remain verified free");
}
if (catalog.tools.length === 62) {
  const langfuse = catalog.tools.find(t => t.id === "langfuse");
  assert.ok(langfuse, "Langfuse must remain in the 62-record catalog");
  assert.equal(langfuse.status, "active", "Langfuse must remain active");
  assert.equal(langfuse.verification_status, "verified", "Langfuse must be source-verified");
  assert.equal(langfuse.pricing_model, "freemium", "Langfuse Cloud and OSS must be distinguished");
  assert.match(langfuse.license, /MIT/i, "Langfuse OSS core must be recorded as MIT");
  assert.ok(langfuse.official_sources.includes("https://langfuse.com/resources/engineering/clarifications"), "Langfuse 2026 licensing clarification must be linked");
  assert.match(langfuse.free_tier_summary, /50\.000 units\/tháng/i, "Langfuse Cloud Hobby quota must be disclosed in Vietnamese");
  assert.match(langfuse.free_tier_summary, /Cloud Hobby[^.]*30 ngày data access/i, "30-day data access must be attributed to Cloud Hobby");
  assert.match(langfuse.free_tier_summary, /không host hoặc chạy agent runtime/i, "Langfuse must not be misrepresented as an agent runtime");
  assert.match(langfuse.free_tier_summary, /máy chủ/i, "Langfuse summary must preserve Vietnamese infrastructure search terms");
  assert.match(langfuse.free_tier_summary, /hạ tầng/i, "Langfuse summary must preserve Vietnamese infrastructure search terms");
}
if (catalog.tools.length === 62) {
  const adk = catalog.tools.find(t => t.id === "google-adk");
  assert.ok(adk, "Google ADK must exist in the verified 62-record catalog");
  assert.equal(adk.status, "active", "Google ADK must be active");
  assert.equal(adk.verification_status, "verified", "Google ADK must be source-verified");
  assert.equal(adk.pricing_model, "free", "Google ADK framework license must remain free");
  assert.equal(adk.pricing_status, "verified_free", "Google ADK framework must remain verified free");
  assert.match(adk.license, /Apache License 2.0/i, "Google ADK license must be recorded as Apache 2.0");
  assert.ok(adk.official_sources.includes("https://github.com/google/adk-python/blob/main/LICENSE"), "Google ADK license source must be official");
  assert.ok(adk.free_tier_summary.includes("Không bao gồm model inference miễn phí"), "Google ADK entry must disclose separate model inference and infrastructure costs");
}
if (catalog.tools.length === 61) {
  const pydantic = catalog.tools.find(t => t.id === "pydantic-ai");
  assert.ok(pydantic, "Pydantic AI must exist in the verified 61-record catalog");
  assert.equal(pydantic.status, "active", "Pydantic AI must be active");
  assert.equal(pydantic.verification_status, "verified", "Pydantic AI must be source-verified");
  assert.equal(pydantic.pricing_model, "free", "Pydantic AI OSS package must remain free");
  assert.equal(pydantic.pricing_status, "verified_free", "Pydantic AI OSS license must remain verified free");
  assert.match(pydantic.license, /MIT/i, "Pydantic AI OSS license must be recorded as MIT");
  assert.ok(pydantic.official_sources.includes("https://pydantic.dev/docs/ai/production/"), "Pydantic AI production documentation must be official");
  assert.ok(pydantic.official_sources.includes("https://github.com/pydantic/pydantic-ai/blob/main/docs/deferred-tools.md"), "Pydantic AI deferred tools documentation must be official");
  assert.ok(pydantic.free_tier_summary.includes("không có Pydantic-hosted agent runtime"), "Pydantic AI entry must disclose no hosted agent runtime");
  assert.ok(pydantic.free_tier_summary.includes("Model-provider APIs"), "Pydantic AI entry must disclose separate model inference costs");

  const langgraph = catalog.tools.find(t => t.id === "langgraph");
  assert.ok(langgraph, "LangGraph must exist in the verified 61-record catalog");
  assert.equal(langgraph.status, "active", "LangGraph must be active");
  assert.equal(langgraph.verification_status, "verified", "LangGraph must be source-verified");
  assert.equal(langgraph.pricing_model, "self_hosted_free_and_cloud_paid", "LangGraph must distinguish OSS self-hosting from hosted services");
  assert.equal(langgraph.pricing_status, "verified_free", "LangGraph OSS license must remain free");
  assert.match(langgraph.license, /MIT/i, "LangGraph OSS license must be recorded as MIT");
  assert.ok(langgraph.official_sources.includes("https://docs.langchain.com/oss/python/langgraph/interrupts"), "LangGraph interrupt documentation must be official");
  assert.ok(langgraph.free_tier_summary.includes("không cung cấp model inference"), "LangGraph entry must disclose separate model inference costs");
  const tool = catalog.tools.find(t => t.id === "temporal");
  assert.ok(tool, "temporal must exist in the verified 60-record catalog");
  assert.equal(tool.status, "active", "temporal must be active");
  assert.equal(tool.verification_status, "verified", "temporal must be source-verified");
  assert.equal(tool.pricing_model, "self_hosted_free_and_cloud_paid", "Temporal must distinguish self-hosted software from Cloud usage");
  assert.equal(tool.pricing_status, "self_hosted_free", "Temporal self-hosted license status must remain explicit");
  assert.match(tool.license, /MIT/i, "Temporal OSS license must be recorded as MIT");
  assert.ok(tool.official_sources.includes("https://temporal.io/pricing"), "Temporal pricing source must be official");
  assert.ok(tool.free_tier_summary.includes("không đồng nghĩa 24/7 miễn phí"), "Temporal entry must disclose infrastructure costs");
  const inspector = catalog.tools.find(t => t.id === "mcp-inspector");
  assert.ok(inspector, "mcp-inspector must exist in the 60-record catalog");
  assert.equal(inspector.status, "active", "mcp-inspector must be active");
  assert.equal(inspector.verification_status, "verified", "mcp-inspector must be source-verified");
  assert.match(inspector.description, /2\.21\.0/, "MCP Inspector release must be current");
  assert.ok(inspector.official_sources.includes("https://modelcontextprotocol.org/docs/2026-07-28/tools/inspector/security"), "MCP Inspector security source must be official");
  assert.ok(inspector.free_tier_summary.includes("secrets.json"), "MCP Inspector entry must disclose headless secret-storage risk");
  const promptfoo = catalog.tools.find(t => t.id === "promptfoo");
  assert.ok(promptfoo, "promptfoo must exist in the 60-record catalog");
  assert.equal(promptfoo.status, "active", "promptfoo must be active");
  assert.equal(promptfoo.verification_status, "verified", "promptfoo must be source-verified");
  assert.equal(promptfoo.license, "MIT", "Promptfoo license must remain MIT");
  assert.ok(promptfoo.official_sources.includes("https://www.promptfoo.dev/pricing/"), "Promptfoo pricing source must be official");
  assert.ok(promptfoo.free_tier_summary.includes("100.000 probes"), "Promptfoo entry must disclose the signed-out monthly probe limit");
  assert.ok(promptfoo.free_tier_summary.includes("không có nghĩa mọi dữ liệu ở lại máy"), "Promptfoo entry must disclose provider data flows");
  const litellm = catalog.tools.find(t => t.id === "litellm");
  assert.ok(litellm, "LiteLLM must exist in the 60-record catalog");
  assert.equal(litellm.status, "active", "LiteLLM must be active");
  assert.equal(litellm.verification_status, "verified", "LiteLLM must be source-verified");
  assert.ok(litellm.license.includes("outside litellm/enterprise"), "LiteLLM license scope must distinguish Enterprise directory");
  assert.ok(litellm.free_tier_summary.includes("PostgreSQL/database"), "LiteLLM entry must disclose database requirement for budgets");
  assert.ok(litellm.free_tier_summary.includes("Inference/model/provider APIs tính phí riêng"), "LiteLLM entry must distinguish software license from inference charges");
}
if (catalog.tools.length === 56) {
  for (const id of ["amazon-bedrock", "amazon-bedrock-agentcore"]) {
    const tool = catalog.tools.find(t => t.id === id);
    assert.ok(tool, `${id} must exist in the verified 56-record catalog`);
    assert.equal(tool.status, "active", `${id} must be active`);
    assert.equal(tool.verification_status, "verified", `${id} must be source-verified`);
  }
}
if (catalog.tools.length === 51) {
  for (const id of ["browser-use", "open-webui"]) {
    const tool = catalog.tools.find(t => t.id === id);
    assert.ok(tool, `${id} must exist in the verified 51-record catalog`);
    assert.equal(tool.status, "active", `${id} must be active`);
    assert.equal(tool.verification_status, "verified", `${id} must be source-verified`);
  }
}
if (catalog.tools.length === 49) {
  for (const id of ["cline", "jan", "librechat"]) {
    const tool = catalog.tools.find(t => t.id === id);
    assert.ok(tool, `${id} must exist in the verified 49-record catalog`);
    assert.equal(tool.status, "active", `${id} must be active`);
    assert.equal(tool.verification_status, "verified", `${id} must be source-verified`);
  }
}

const ragas = catalog.tools.find(t => t.id === "ragas");
assert.ok(ragas, "Ragas must remain in the AI Bank");
assert.equal(ragas.status, "active", "Ragas must remain active");
assert.equal(ragas.verification_status, "verified", "Ragas must remain source-verified");
assert.match(ragas.license, /Apache-2\.0/, "Ragas license must be explicit");
assert.match(ragas.free_tier_summary, /experiment-based/i, "Ragas v0.4 experiment architecture must be disclosed");
assert.match(ragas.free_tier_summary, /LLM judge/i, "Ragas evaluator API cost caveat must be disclosed");

const flowise = catalog.tools.find(t => t.id === "flowise");
assert.equal(flowise?.status, "deprecated", "Flowise must remain marked deprecated after its official sunset");
assert.equal(flowise?.pricing_model, "unknown", "Flowise pricing model must not be inferred after sunset");
assert.equal(flowise?.pricing_status, "unknown", "Flowise Cloud pricing must remain unverified");
assert.equal(flowise?.verification_status, "verified", "Flowise sunset facts must be verified even though the tool is deprecated");
assert.equal(catalog.tools.find(t => t.id === "notebooklm")?.name, "NotebookLM", "NotebookLM must keep its canonical ID and name");
assert.ok(!catalog.tools.some(t => t.id === "gemini-notebook"), "legacy Gemini Notebook ID must not return");
assert.ok(!fs.existsSync("preview-output/data/review"), "candidate review data must not be public in preview");
assert.match(html, /<meta name="robots" content="noindex,nofollow,noarchive">/, "preview HTML must be noindex");
assert.match(fs.readFileSync("preview-output/_headers", "utf8"), /X-Robots-Tag:\s*noindex,\s*nofollow,\s*noarchive/i, "preview response headers must be noindex");

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (["/", "/ngan-hang-ai", "/ngan-hang-ai.html"].includes(url.pathname)) {
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
    }
    if (url.pathname === "/data/ai-tools.json") {
      return route.fulfill({ status: 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(catalog) });
    }
    return route.fulfill({ status: 404, body: "not found" });
  });

  await page.goto("http://127.0.0.1/ngan-hang-ai");
  await page.waitForFunction(count => document.querySelector("#bank-count")?.textContent.includes(` / ${count} công cụ`), activeTools.length);
  await page.waitForFunction(total => document.querySelector("#bank-count")?.textContent.includes(`Tổng danh mục: ${total}.`), activeTools.length);
  const cards = page.locator("#bank-grid .tool-card");
  assert.equal(await cards.count(), 24, "first page must show 24 active cards");
  const pageCount = Math.ceil(activeTools.length / 24);
  assert.match(await page.locator("#bank-pagination").innerText(), new RegExp(`Trang 1 \\/ ${pageCount}`));

  for (const name of ["Langfuse", "NotebookLM", ...searchNames]) {
    await page.locator("#bank-search").fill(name);
    await page.waitForFunction(name => {
      const cards = [...document.querySelectorAll("#bank-grid .tool-card")];
      return cards.some(card => card.innerText.toLocaleLowerCase("vi").includes(name.toLocaleLowerCase("vi")));
    }, name);
    assert.ok((await page.locator("#bank-grid").innerText()).toLocaleLowerCase("vi").includes(name.toLocaleLowerCase("vi")), `${name} must be searchable`);
  }

  await page.locator("#bank-search").fill("");
  await page.locator("#bank-sort").selectOption("name");
  await page.waitForFunction(() => document.querySelectorAll("#bank-grid .tool-card").length === 24);
  assert.match(await page.locator("#bank-grid .tool-card h2").first().innerText(), /^Activepieces$/);

  for (let pageNumber = 1; pageNumber < pageCount; pageNumber++) {
    await page.locator("#bank-pagination button").last().click();
  }
  const lastPageCount = activeTools.length - (pageCount - 1) * 24;
  await page.waitForFunction(count => document.querySelectorAll("#bank-grid .tool-card").length === count, lastPageCount);
  assert.match(await page.locator("#bank-pagination").innerText(), new RegExp(`Trang ${pageCount} \\/ ${pageCount}`));
  await page.locator("#bank-pagination button").first().click();
  await page.waitForFunction(() => document.querySelectorAll("#bank-grid .tool-card").length === 24);

  await page.locator("#bank-verification").selectOption("needs_review");
  await page.waitForFunction(() => document.querySelectorAll("#bank-grid .tool-card").length === 0);
  const reviewText = await page.locator("#bank-grid").innerText();
  assert.ok(!reviewText.includes("EasyOCR"), "verified EasyOCR must not appear in the needs_review filter");
  assert.ok(!reviewText.includes("Flowise"), "deprecated Flowise must stay hidden from public active results");

  console.log(`PASS Chromium catalog E2E: ${catalog.tools.length} total / ${activeTools.length} active; 24+${activeTools.length - 24} pagination; ${searchNames.length} available catalog additions searchable; canonical IDs; A-Z sort; empty review filter; Preview noindex and candidate isolation.`);
} finally {
  await browser.close();
}
