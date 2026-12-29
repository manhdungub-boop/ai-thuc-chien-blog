import { afterEach, beforeEach, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect } from "./test-compat.mjs";
import { createLegacyStoresRuntime } from "./legacy-stores-test-harness.mjs";
import { recordHumanClaimReview } from "../src/human-claim-review.mjs";
import { compactEvidenceReadinessDiagnostics } from "../src/draft-artifact-store.mjs";
import { buildArticleAuthoringBrief } from "../src/article-authoring-brief.mjs";

const sources = [
  { title: "Official source one", publisher: "OpenAI News", url: "https://openai.com/index/paper", accessed_at: "2026-11-18T00:00:00.000Z" },
  { title: "Official source two", publisher: "Google DeepMind", url: "https://deepmind.google/blog/report", accessed_at: "2026-11-18T00:00:00.000Z" },
  { title: "Official source three", publisher: "Hugging Face", url: "https://huggingface.co/blog/guide", accessed_at: "2026-11-18T00:00:00.000Z" }
];
function validDraft() {
  const p = "Trí tuệ nhân tạo đang thay đổi cách tổ chức nghiên cứu, phát triển phần mềm và tự động hóa quy trình. Các nhóm triển khai cần xác định mục tiêu, giới hạn dữ liệu, đánh giá kết quả và giám sát rủi ro trước khi đưa hệ thống vào sử dụng. ";
  const body = ["## Tổng quan",p.repeat(8)+"[1]","## Kiến trúc hệ thống",p.repeat(8)+"[2]","## Quy trình triển khai",p.repeat(8)+"[3]","## An toàn và quản trị",p.repeat(8),"## Kết luận",p.repeat(4)].join("\n\n");
  return {
    title: "Xây dựng hệ thống AI agent an toàn và hiệu quả",
    slug: "xay-dung-he-thong-ai-agent-an-toan",
    meta_description: "Hướng dẫn xây dựng hệ thống AI agent có kiểm soát, an toàn, minh bạch và hiệu quả cho quy trình tự động hóa trong thực tế triển khai.",
    author: "DUNG - AI", language: "vi", body_markdown: body, sources: sources.map(source => ({ ...source })),
    copyright_notice: "© DUNG - AI. Bản quyền nội dung thuộc về tác giả; các nguồn tham khảo được ghi nhận riêng."
  };
}

const REVIEWER_AUTH_BINDINGS = {
  AGENT_REVIEWER_AUTH_ENABLED: "true",
  GOOGLE_REVIEWER_CLIENT_ID: "test-reviewer-client-id-12345678901234567890",
  GOOGLE_REVIEWER_CLIENT_SECRET: "test-reviewer-client-secret-12345678901234567890",
  GOOGLE_REVIEWER_REDIRECT_URI: "https://ai-thuc-chien-agent-runtime-preview.manhdungub.workers.dev/auth/google/callback",
  GOOGLE_REVIEWER_ALLOWED_EMAILS: "reviewer@gmail.com",
  GOOGLE_REVIEWER_STATE_SECRET: "isolated-test-state-secret-12345678901234567890",
  GOOGLE_REVIEWER_SESSION_SECRET: "isolated-test-session-secret-12345678901234567890"
};

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function makeSignedReviewerSession(payload) {
  const encoded = base64url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(REVIEWER_AUTH_BINDINGS.GOOGLE_REVIEWER_SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encoded));
  return encoded + "." + base64url(new Uint8Array(signature));
}
describe("AgentDraftStore Durable Object", () => {
  let store; let runtime; let testIndex = 0;
  beforeEach(async () => {
    testIndex += 1;
    runtime = await createLegacyStoresRuntime();
    store = runtime.drafts.get(runtime.drafts.idFromName("agent-draft-store-test-" + testIndex));
    expect(await store.setRuntimePaused(false, 1)).toMatchObject({
      updated: true, paused: false, version: 1
    });
  });
  afterEach(async () => {
    await runtime?.mf.dispose();
  });

  it("migrates legacy draft rows before backfilling content versions when evidence columns are absent", async () => {
    const migrated = await store.testRunLegacySchemaMigration();
    for (const column of [
      "ledger_json", "review_record_json", "evidence_readiness_json",
      "research_evidence_json", "content_version"
    ]) {
      expect(migrated.columns.includes(column)).toBe(true);
    }
    expect(migrated.row).toMatchObject({
      version: 7,
      content_version: 7,
      ledger_json: null,
      review_record_json: null,
      evidence_readiness_json: null,
      research_evidence_json: null
    });
  });

  it("fences every public draft creation RPC with the durable Pause latch", async () => {
    const initiallyPausedStore = runtime.drafts.get(
      runtime.drafts.idFromName("agent-draft-store-default-paused-" + testIndex)
    );
    expect(await initiallyPausedStore.createDraft("draft-paused-direct-0001", validDraft()))
      .toEqual({ accepted: false, reason: "runtime_paused" });
    expect(await initiallyPausedStore.createDraftFromAgent("agent-paused-0001", validDraft(), [], 0))
      .toEqual({ accepted: false, reason: "runtime_paused" });

    expect(await store.createDraftFromAgent("agent-paused-0002", validDraft(), [], 1))
      .toMatchObject({ accepted: true });
    expect(await store.setRuntimePaused(true, 2))
      .toMatchObject({ updated: true, paused: true, version: 2 });
    expect(await store.createDraft("draft-after-pause-0001", validDraft()))
      .toEqual({ accepted: false, reason: "runtime_paused" });
    expect(await store.createDraftFromAgent("agent-after-pause-0001", validDraft(), [], 1))
      .toEqual({ accepted: false, reason: "runtime_paused" });
    expect(await store.createDraftFromAgent("agent-after-pause-0002", validDraft(), [], 2))
      .toEqual({ accepted: false, reason: "runtime_paused" });
    expect(await store.setRuntimePaused(false, 1))
      .toMatchObject({ updated: false, reason: "runtime_control_version_stale" });
    expect(await store.getDraft("draft-after-pause-0001")).toBeNull();
    expect(await store.getDraft("agent-after-pause-0001")).toBeNull();
  });

  it("serializes concurrent draft admission and emergency Pause without a post-Pause commit", async () => {
    expect(await store.setRuntimePaused(false, 1))
      .toMatchObject({ updated: true, paused: false, version: 1 });

    const [created, paused] = await Promise.all([
      store.createDraftFromAgent("agent-concurrent-pause-0001", validDraft(), [], 1),
      store.setRuntimePaused(true, 2)
    ]);

    expect(paused).toMatchObject({ updated: true, paused: true, version: 2 });
    if (created.accepted) {
      // If the create transaction linearized first, that draft predates Pause.
      expect(created.duplicate).toBe(false);
      expect(Boolean(await store.getDraft("agent-concurrent-pause-0001"))).toBe(true);
    } else {
      expect(created).toEqual({ accepted: false, reason: "runtime_paused" });
      expect(await store.getDraft("agent-concurrent-pause-0001")).toBeNull();
    }

    // Once Pause has committed, no later call with either the old or current
    // version may create an agent draft until an explicit newer Resume.
    expect(await store.createDraftFromAgent("agent-after-concurrent-pause-0002", validDraft(), [], 1))
      .toEqual({ accepted: false, reason: "runtime_paused" });
    expect(await store.createDraftFromAgent("agent-after-concurrent-pause-0003", validDraft(), [], 2))
      .toEqual({ accepted: false, reason: "runtime_paused" });
    expect(await store.setRuntimePaused(false, 1))
      .toMatchObject({ updated: false, reason: "runtime_control_version_stale" });
  });

  it("keeps the durable Draft Store Pause fence across a runtime restart", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "ai-thuc-chien-draft-pause-restart-"));
    let first;
    let second;
    try {
      await runtime?.mf.dispose();
      runtime = null;
      first = await createLegacyStoresRuntime({ persistDir: directory });
      const firstStore = first.drafts.get(first.drafts.idFromName("agent-draft-store-restart"));
      expect(await firstStore.setRuntimePaused(false, 1))
        .toMatchObject({ updated: true, paused: false, version: 1 });
      expect(await firstStore.setRuntimePaused(true, 2))
        .toMatchObject({ updated: true, paused: true, version: 2 });
      await first.mf.dispose();
      first = null;

      second = await createLegacyStoresRuntime({ persistDir: directory });
      const restoredStore = second.drafts.get(second.drafts.idFromName("agent-draft-store-restart"));
      expect(await restoredStore.setRuntimePaused(false, 1))
        .toMatchObject({ updated: false, reason: "runtime_control_version_stale", current_version: 2 });
      expect(await restoredStore.setRuntimePaused(true, 2))
        .toMatchObject({ updated: true, duplicate: true, paused: true, version: 2 });
      expect(await restoredStore.createDraftFromAgent("agent-after-restart-0001", validDraft(), [], 1))
        .toEqual({ accepted: false, reason: "runtime_paused" });
      expect(await restoredStore.getDraft("agent-after-restart-0001")).toBeNull();
    } finally {
      if (first) await first.mf.dispose();
      if (second) await second.mf.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("allows an emergency Pause to fence an unpaused Draft Store with a newer local version", async () => {
    expect(await store.setRuntimePaused(false, 10)).toMatchObject({
      updated: true, paused: false, version: 10
    });
    expect(await store.setRuntimePaused(true, 2)).toMatchObject({
      updated: true, stale_version: true, paused: true, version: 11
    });
    expect(await store.setRuntimePaused(false, 10)).toMatchObject({
      updated: false, reason: "runtime_control_version_stale", current_version: 11
    });
    expect(await store.createDraftFromAgent("agent-stale-pause-0001", validDraft(), [], 10))
      .toEqual({ accepted: false, reason: "runtime_paused" });
  });

  it("stores an eligible article only in the human-review queue", async () => {
    const result = await store.createDraft("draft-review-0001", validDraft());
    expect(result.accepted).toBe(true);
    expect(result.artifact.status).toBe("pending_human_review");
    expect(result.artifact.quality_review.publication_authorized).toBe(false);
    expect(result.artifact.quality_review.provider_id).toBe("article-quality-gate");
    expect(await store.listPendingReviews()).toHaveLength(1);
    expect(await store.stats()).toEqual({ pending_human_review: 1 });
  });
  it("persists a research-backed authoring scaffold only as needs_revision, never in the review queue", async () => {
    const evidence = [
      { source: "OpenAI News", title: "OpenAI research update", url: "https://openai.com/index/research-update", retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked", excerpt: "A retrieved passage containing source context, method descriptions, limitations, and reported research details for later human inspection." },
      { source: "Google DeepMind", title: "DeepMind research report", url: "https://deepmind.google/blog/research-report", retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked", excerpt: "A second retrieved passage describing the research context, stated methodology, limitations, and findings for later human inspection." },
      { source: "Hugging Face", title: "Hugging Face engineering article", url: "https://huggingface.co/blog/engineering-article", retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked", excerpt: "A third retrieved passage outlining platform engineering context, reported implementation details, and limitations for human inspection." }
    ];
    const brief = buildArticleAuthoringBrief({
      topic: "Ứng dụng AI Agent trong tự động hóa công việc và phát triển sản phẩm",
      researchEvidence: evidence
    });
    expect(brief.prepared).toBe(true);
    const result = await store.createDraft("article-brief-scaffold-01", brief.draft);
    expect(result.accepted).toBe(true);
    expect(result.artifact.status).toBe("needs_revision");
    expect(result.artifact.quality_review.ok).toBe(false);
    expect(result.artifact.draft.claims).toBeUndefined();
    expect(result.artifact.quality_review.publication_authorized).toBe(false);
    expect(await store.listPendingReviews()).toHaveLength(0);
    const authoringQueue = await store.listNeedsRevision(20);
    expect(authoringQueue).toHaveLength(1);
    expect(authoringQueue[0]).toMatchObject({
      id: "article-brief-scaffold-01",
      status: "needs_revision",
      title: brief.draft.title
    });
    expect(authoringQueue[0]).not.toHaveProperty("body_markdown");
  });

  it("re-runs quality review against an exact artifact version without authorizing publication", async () => {
    const created = await store.createDraft("draft-review-rerun-01", validDraft());
    const reviewed = await store.reviewDraft("draft-review-rerun-01", created.artifact.version);
    expect(reviewed.reviewed).toBe(true);
    expect(reviewed.artifact.version).toBe(created.artifact.version);
    expect(reviewed.artifact.status).toBe("pending_human_review");
    expect(reviewed.artifact.quality_review.ok).toBe(true);
    expect(reviewed.human_review_required).toBe(true);
    expect(reviewed.publication_authorized).toBe(false);

    const stale = await store.reviewDraft("draft-review-rerun-01", 99);
    expect(stale).toMatchObject({ reviewed: false, reason: "version_conflict", current_version: 1 });
    expect(await store.reviewDraft("missing-review-0001", 1))
      .toEqual({ reviewed: false, reason: "artifact_not_found" });
  });

  it("routes failed quality checks to needs_revision", async () => {
    const draft = validDraft(); draft.author = "Unverified Author";
    const result = await store.createDraft("draft-review-0002", draft);
    expect(result.artifact.status).toBe("needs_revision");
    expect(result.artifact.quality_review.publication_authorized).toBe(false);
    expect(await store.listPendingReviews()).toHaveLength(0);
  });
  it("is idempotent and rejects artifact ID collisions", async () => {
    const draft = validDraft();
    expect((await store.createDraft("draft-review-0003", draft)).accepted).toBe(true);
    expect((await store.createDraft("draft-review-0003", draft)).duplicate).toBe(true);
    expect(await store.createDraft("draft-review-0003", { ...draft, title: "Different title" }))
      .toEqual({ accepted: false, reason: "artifact_id_conflict" });
  });
  it("uses optimistic version checks for revisions", async () => {
    await store.createDraft("draft-review-0004", validDraft());
    const revised = validDraft(); revised.title = "Xây dựng hệ thống AI agent an toàn và hiệu quả hơn";
    const result = await store.reviseDraft("draft-review-0004", 1, revised);
    const stale = await store.reviseDraft("draft-review-0004", 1, validDraft());
    expect(result.artifact.version).toBe(2);
    expect(stale).toMatchObject({ updated: false, reason: "version_conflict", current_version: 2 });
  });
  it("rejects unknown fields, malformed sources, and oversized artifacts", async () => {
    expect(await store.createDraft("draft-review-0005", { ...validDraft(), publish: true }))
      .toEqual({ accepted: false, reason: "draft_schema_mismatch" });
    const malformed = validDraft(); malformed.sources[0] = { title: "bad" };
    expect(await store.createDraft("draft-review-0006", malformed))
      .toEqual({ accepted: false, reason: "invalid_source_shape" });
    const oversized = validDraft(); oversized.body_markdown = "x".repeat(50 * 1024);
    expect(await store.createDraft("draft-review-0007", oversized))
      .toEqual({ accepted: false, reason: "invalid_body_markdown" });
  });

  it("persists retrieved source excerpts as a pending ledger bound to the exact draft version", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-ledger-01",
      claim: "The draft store binds evidence to a specific article version.",
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const retrievedEvidence = [
      {
        source: "OpenAI News", title: "Evidence storage", url: sources[0].url,
        retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked",
        excerpt: "This retrieved excerpt describes evidence storage, version binding, review snapshots, and the separation between human review and publication."
      },
      {
        source: "Google DeepMind", title: "Review workflow", url: sources[1].url,
        retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked",
        excerpt: "This second retrieved excerpt describes review workflow controls, evidence traceability, versioned records, and independent human assessment."
      }
    ];
    const created = await store.createDraft("draft-ledger-0001", draft, retrievedEvidence);
    expect(created.artifact.research_evidence).toHaveLength(2);
    const result = await store.storeEvidenceLedger("draft-ledger-0001", created.artifact.version);
    expect(result.stored).toBe(true);
    expect(result.artifact.version).toBe(2);
    expect(result.artifact.content_version).toBe(1);
    expect(result.artifact.evidence_review).toMatchObject({
      ledger: {
        status: "all_claims_traceable_pending_human_review",
        draft_version: 1,
        claims: [{
          claim_id: "claim-ledger-01",
          status: "traceable_evidence_pending_human_review"
        }]
      },
      review_record: null,
      readiness: null
    });
    expect(result.publication_authorized).toBe(false);
  });

  it("rejects evidence-ledger persistence after Emergency Pause", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-ledger-paused-01",
      claim: "Evidence ledger writes must stop after Emergency Pause.",
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const created = await store.createDraft("draft-ledger-paused-01", draft);
    expect(created.accepted).toBe(true);
    expect(await store.setRuntimePaused(true, 2)).toMatchObject({
      updated: true, paused: true, version: 2
    });
    const evidence = [
      { source: "OpenAI News", title: "A", url: sources[0].url, status: "source_retrieved_not_fact_checked", excerpt: "A sufficiently long retrieved source excerpt describing the evidence process, its constraints, and the exact technical behavior for a reviewer." },
      { source: "Google DeepMind", title: "B", url: sources[1].url, status: "source_retrieved_not_fact_checked", excerpt: "A second sufficiently long retrieved source excerpt describing the evidence process, its constraints, and the exact technical behavior for a reviewer." }
    ];
    expect(await store.storeEvidenceLedger("draft-ledger-paused-01", created.artifact.version, evidence))
      .toEqual({ stored: false, reason: "runtime_paused" });
    const unchanged = await store.getDraft("draft-ledger-paused-01");
    expect(unchanged.version).toBe(created.artifact.version);
    expect(unchanged.evidence_review).toBeNull();
    expect(await store.setRuntimePaused(false, 1)).toMatchObject({
      updated: false, reason: "runtime_control_version_stale"
    });
  });

  it("rejects content revision and quality-review writes after Emergency Pause", async () => {
    const draft = validDraft();
    const created = await store.createDraft("draft-pause-revision-01", draft);
    expect(created.accepted).toBe(true);
    const revisedDraft = { ...draft, title: "Không được phép sửa sau Pause" };
    expect(await store.setRuntimePaused(true, 2)).toMatchObject({
      updated: true, paused: true, version: 2
    });

    expect(await store.reviseDraft("draft-pause-revision-01", created.artifact.version, revisedDraft))
      .toEqual({ updated: false, reason: "runtime_paused" });
    expect(await store.reviewDraft("draft-pause-revision-01", created.artifact.version))
      .toEqual({ reviewed: false, reason: "runtime_paused" });

    const unchanged = await store.getDraft("draft-pause-revision-01");
    expect(unchanged.version).toBe(created.artifact.version);
    expect(unchanged.draft.title).toBe(draft.title);
    expect(unchanged.quality_review.ok).toBe(created.artifact.quality_review.ok);
    expect(unchanged.quality_review.status).toBe(created.artifact.quality_review.status);
    expect(await store.setRuntimePaused(false, 1))
      .toMatchObject({ updated: false, reason: "runtime_control_version_stale" });
  });

  it("requires reviewer mutations to match the authoritative control version at the local commit boundary", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-control-version-01",
      claim: "Reviewer writes must be fenced by the authoritative runtime-control version.",
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const created = await store.createDraft("draft-control-version-01", draft);
    expect(created.accepted).toBe(true);

    expect(await store.reviseDraft(
      "draft-control-version-01", created.artifact.version, { ...draft, title: "Stale control version" }, 2
    )).toEqual({ updated: false, reason: "runtime_control_version_conflict" });
    expect(await store.storeEvidenceLedger(
      "draft-control-version-01", created.artifact.version, undefined, 2
    )).toEqual({ stored: false, reason: "runtime_control_version_conflict" });

    const unchanged = await store.getDraft("draft-control-version-01");
    expect(unchanged.version).toBe(created.artifact.version);
    expect(unchanged.draft.title).toBe(draft.title);
    expect(await store.reviseDraft(
      "draft-control-version-01", created.artifact.version, { ...draft, title: "Matching control version" }, 1
    )).toMatchObject({ updated: true });
  });

  it("requires a verified Google reviewer session before authoring revisions or claim decisions", async () => {
    const created = await store.createDraft("draft-reviewer-auth-01", validDraft());
    const revised = await store.reviseDraftForReviewer(
      "draft-reviewer-auth-01", created.artifact.version, validDraft(), undefined
    );
    expect(revised).toMatchObject({
      authorized: false,
      updated: false,
      reason: "reviewer_auth_not_configured"
    });
    const decision = await store.recordReviewerClaimDecisions(
      "draft-reviewer-auth-01", created.artifact.version, [], undefined
    );
    expect(decision).toMatchObject({
      authorized: false,
      recorded: false,
      reason: "reviewer_auth_not_configured"
    });
    expect((await store.getDraft("draft-reviewer-auth-01")).version).toBe(1);
  });

  it("rejects unverified, duplicate, or oversized research excerpts at artifact creation", async () => {
    const validEvidence = [{
      source: "OpenAI News",
      title: "Research evidence",
      url: "https://openai.com/index/research-evidence",
      retrieved_at: "2026-11-19T00:00:00.000Z",
      status: "source_retrieved_not_fact_checked",
      excerpt: "A sufficiently long retrieved source excerpt describing the research context, method, limitations and reported observations for a human reviewer to inspect."
    }];
    expect(await store.createDraft("draft-evidence-invalid-01", validDraft(), [
      { ...validEvidence[0], status: "http_403" }
    ])).toMatchObject({ accepted: false, reason: "invalid_retrieved_evidence_item" });
    expect(await store.createDraft("draft-evidence-invalid-02", validDraft(), [
      validEvidence[0], validEvidence[0]
    ])).toMatchObject({ accepted: false, reason: "retrieved_evidence_url_or_publisher_rejected" });
  });

  it("rejects stale, duplicate, unverified, or incomplete evidence-ledger writes", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-ledger-02",
      claim: "The draft store rejects incomplete evidence ledgers.",
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const created = await store.createDraft("draft-ledger-0002", draft);
    const evidence = [
      { source: "OpenAI News", title: "A", url: sources[0].url, status: "source_retrieved_not_fact_checked", excerpt: "A sufficiently long retrieved source excerpt describing the evidence process, its constraints, and the exact technical behavior for a reviewer." },
      { source: "Google DeepMind", title: "B", url: sources[1].url, status: "source_retrieved_not_fact_checked", excerpt: "A second sufficiently long retrieved source excerpt describing the evidence process, its constraints, and the exact technical behavior for a reviewer." }
    ];
    expect(await store.storeEvidenceLedger("draft-ledger-0002", 2, evidence))
      .toMatchObject({ stored: false, reason: "version_conflict", current_version: 1 });
    expect(await store.storeEvidenceLedger("draft-ledger-0002", 1, [evidence[0]]))
      .toMatchObject({ stored: false, reason: "invalid_retrieved_evidence_batch" });
    expect((await store.storeEvidenceLedger("draft-ledger-0002", 1, [{ ...evidence[0], status: "http_404" }, evidence[1]])).stored)
      .toBe(false);
    expect((await store.storeEvidenceLedger("draft-ledger-0002", 1, evidence)).stored).toBe(true);
    expect(await store.storeEvidenceLedger("draft-ledger-0002", 2, evidence))
      .toMatchObject({ stored: false, reason: "evidence_ledger_already_exists" });
  });

  it("reserves review-record capacity by bounding the persisted evidence ledger", async () => {
    const draft = validDraft();
    draft.claims = Array.from({ length: 20 }, (_, index) => ({
      claim_id: "claim-capacity-" + index,
      claim: "This claim verifies reserved space for human review. " + "x".repeat(40),
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }));
    const excerptOne = ("OpenAI source excerpt for ledger capacity testing. " + "A".repeat(550)).slice(0, 600);
    const excerptTwo = ("DeepMind source excerpt for ledger capacity testing. " + "B".repeat(550)).slice(0, 600);
    const evidence = [
      { source: "OpenAI News", title: "Capacity source one", url: sources[0].url, retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked", excerpt: excerptOne },
      { source: "Google DeepMind", title: "Capacity source two", url: sources[1].url, retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked", excerpt: excerptTwo }
    ];
    const created = await store.createDraft("draft-ledger-capacity-01", draft, evidence);
    if (!created.accepted) throw new Error("capacity fixture rejected: " + created.reason);
    const result = await store.storeEvidenceLedger("draft-ledger-capacity-01", created.artifact.version);
    expect(result).toMatchObject({ stored: false, reason: "evidence_review_too_large" });
    expect((await store.getDraft("draft-ledger-capacity-01")).evidence_review).toBeNull();
  });

  it("compacts repeated evidence-summary notes while retaining negative readiness status", async () => {
    const note = "A detailed reviewer explanation that must remain in the original review record.";
    const compacted = compactEvidenceReadinessDiagnostics({
      status: "article_claim_evidence_not_ready",
      publication_authorized: false,
      evidence_summary: {
        evidence_decision_counts: { supports: 2, contradicts: 1, insufficient: 1 },
        contradiction_count: 1,
        insufficient_count: 1,
        claims_with_contradicting_evidence: ["claim-1"],
        claims_with_insufficient_evidence: ["claim-2"],
        contradicting_evidence: [{ claim_id: "claim-1", source_url: sources[0].url, reviewer_note: note }],
        insufficient_evidence: [{ claim_id: "claim-2", source_url: sources[1].url, reviewer_note: note }]
      },
      issues: [{ code: "claim_not_supported", detail: note }],
      unreviewed_quantitative_claim_candidates: [],
      article_quality: {
        ok: false, status: "needs_revision",
        metrics: { word_count: 700, section_count: 4, source_count: 3 },
        issues: [{ code: "unsafe_markup", detail: "x".repeat(100_000) }],
        arbitrary_nested_payload: "x".repeat(100_000)
      },
      arbitrary_nested_payload: { padding: "x".repeat(100_000) }
    });
    expect(compacted.status).toBe("article_claim_evidence_not_ready");
    expect(compacted.publication_authorized).toBe(false);
    expect(compacted.evidence_summary.evidence_decision_counts).toEqual({ supports: 2, contradicts: 1, insufficient: 1 });
    expect(compacted.evidence_summary.insufficient_count).toBe(1);
    expect(compacted.evidence_summary).not.toHaveProperty("contradicting_evidence");
    expect(compacted.evidence_summary).not.toHaveProperty("insufficient_evidence");
    expect(compacted.article_quality.issue_codes).toEqual(["unsafe_markup"]);
    expect(compacted).not.toHaveProperty("arbitrary_nested_payload");
    expect(JSON.stringify(compacted)).not.toContain(note);
    expect(compacted.issues[0].code).toBe("claim_not_supported");
    expect(new TextEncoder().encode(JSON.stringify(compacted)).byteLength <= 8 * 1024).toBe(true);
  });

  it("keeps readiness within its reserved byte budget while preserving the release status", async () => {
    const longId = "c".repeat(64);
    const compacted = compactEvidenceReadinessDiagnostics({
      ok: false,
      status: "article_claim_evidence_not_ready",
      review_status: "human_review_record_verified",
      claims_assessed: 40,
      evidence_summary: {
        evidence_decision_counts: { supports: 0, contradicts: 80, insufficient: 80 },
        contradiction_count: 80,
        insufficient_count: 80,
        claims_with_contradicting_evidence: Array.from({ length: 40 }, () => longId),
        claims_with_insufficient_evidence: Array.from({ length: 40 }, () => longId)
      },
      issues: Array.from({ length: 20 }, () => ({
        code: "x".repeat(64), claim_id: longId, detection: "y".repeat(64), decision: "z".repeat(32)
      })),
      unreviewed_quantitative_claim_candidates: Array.from({ length: 20 }, () => ({
        code: "x".repeat(64), claim_id: longId, detection: "y".repeat(64), decision: "z".repeat(32)
      })),
      publication_authorized: true,
      content_published: true,
      social_post_published: true
    });
    expect(compacted.status).toBe("article_claim_evidence_not_ready");
    expect(compacted.publication_authorized).toBe(false);
    expect(compacted.content_published).toBe(false);
    expect(compacted.social_post_published).toBe(false);
    expect(new TextEncoder().encode(JSON.stringify(compacted)).byteLength <= 8 * 1024).toBe(true);
  });

  it("invalidates a persisted evidence ledger when the article draft is revised", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-ledger-03",
      claim: "The ledger is invalidated when article content changes.",
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const created = await store.createDraft("draft-ledger-0003", draft);
    const evidence = [
      { source: "OpenAI News", title: "A", url: sources[0].url, status: "source_retrieved_not_fact_checked", excerpt: "A sufficiently long retrieved source excerpt describing versioned article review and evidence invalidation after a content change." },
      { source: "Google DeepMind", title: "B", url: sources[1].url, status: "source_retrieved_not_fact_checked", excerpt: "A second sufficiently long retrieved source excerpt describing versioned article review and evidence invalidation after a content change." }
    ];
    const stored = await store.storeEvidenceLedger("draft-ledger-0003", created.artifact.version, evidence);
    const revisedDraft = { ...draft, title: "Bản sửa đổi có phiên bản mới" };
    const revised = await store.reviseDraft("draft-ledger-0003", stored.artifact.version, revisedDraft);
    expect(revised.updated).toBe(true);
    expect(revised.artifact.version).toBe(3);
    expect(revised.artifact.content_version).toBe(2);
    expect(revised.artifact.evidence_review).toBeNull();
  });

  it("rejects evidence-review writes without a cryptographically verified Google session", async () => {
    const draft = validDraft();
    const claim = "The draft store keeps article evidence reviews isolated.";
    draft.claims = [{
      claim_id: "claim-store-1",
      claim,
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const created = await store.createDraft("draft-review-0009", draft);
    const ledgerSources = [
      { source: "OpenAI News", title: "One", url: sources[0].url, host: "openai.com", excerpt: "This source describes isolated article evidence storage, review snapshots, and the limits of what a persisted record can establish. ".repeat(2).slice(0, 180) },
      { source: "Google DeepMind", title: "Two", url: sources[1].url, host: "deepmind.google", excerpt: "This second source describes controlled review workflows, evidence traceability, and the separation between review and publication. ".repeat(2).slice(0, 180) }
    ];
    const ledger = {
      status: "all_claims_traceable_pending_human_review",
      safety: { human_review_required: true, publication_authorized: false },
      claims: [{
        claim_id: "claim-store-1",
        claim,
        status: "traceable_evidence_pending_human_review",
        sources: ledgerSources
      }]
    };
    const now = Date.now();
    const reviewRecord = await recordHumanClaimReview(
      ledger,
      [{ claim_id: "claim-store-1", decision: "supported", reviewer_note: "Both cited excerpts address the stated storage behavior.", evidence_reviews: [{ source_url: sources[0].url, decision: "supports", reviewer_note: "The first passage directly supports the exact storage behavior described." }, { source_url: sources[1].url, decision: "supports", reviewer_note: "The second passage independently supports the exact storage behavior described." }] }],
      { reviewer_ref: "editor.dung", reviewed_at: new Date(now - 60_000).toISOString() },
      { now }
    );
    const recorded = await store.recordEvidenceReview("draft-review-0009", created.artifact.version, ledger, reviewRecord);
    expect(recorded).toMatchObject({ recorded: false, reason: "reviewer_auth_not_configured" });
    expect((await store.getDraft("draft-review-0009")).evidence_review).toBeNull();
    expect(await store.listOwnerReleaseReviews()).toHaveLength(0);
  });

  it("rejects tampered and valid evidence-review writes when no signed reviewer session is supplied", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-store-2",
      claim: "The draft store keeps article evidence reviews isolated.",
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const created = await store.createDraft("draft-review-0010", draft);
    const ledgerSources = [
      { source: "OpenAI News", title: "One", url: sources[0].url, host: "openai.com", excerpt: "This source describes isolated article evidence storage, review snapshots, and the limits of what a persisted record can establish. ".repeat(2).slice(0, 180) },
      { source: "Google DeepMind", title: "Two", url: sources[1].url, host: "deepmind.google", excerpt: "This second source describes controlled review workflows, evidence traceability, and the separation between review and publication. ".repeat(2).slice(0, 180) }
    ];
    const ledger = {
      status: "all_claims_traceable_pending_human_review",
      safety: { human_review_required: true, publication_authorized: false },
      claims: [{
        claim_id: "claim-store-2",
        claim: draft.claims[0].claim,
        status: "traceable_evidence_pending_human_review",
        sources: ledgerSources
      }]
    };
    const now = Date.parse("2026-11-18T12:01:00.000Z");
    const reviewRecord = await recordHumanClaimReview(
      ledger,
      [{ claim_id: "claim-store-2", decision: "supported", reviewer_note: "Both cited excerpts address the stated storage behavior.", evidence_reviews: [{ source_url: sources[0].url, decision: "supports", reviewer_note: "The first passage directly supports the exact storage behavior described." }, { source_url: sources[1].url, decision: "supports", reviewer_note: "The second passage independently supports the exact storage behavior described." }] }],
      { reviewer_ref: "editor.dung", reviewed_at: new Date(now - 60_000).toISOString() },
      { now }
    );
    const tampered = {
      ...reviewRecord,
      claims: reviewRecord.claims.map(item => ({ ...item, reviewer_note: "Changed reviewer note after fingerprinting." }))
    };
    const rejected = await store.recordEvidenceReview("draft-review-0010", created.artifact.version, ledger, tampered);
    expect(rejected).toMatchObject({ recorded: false, reason: "reviewer_auth_not_configured" });
    const recorded = await store.recordEvidenceReview("draft-review-0010", created.artifact.version, ledger, reviewRecord);
    expect(recorded).toMatchObject({ recorded: false, reason: "reviewer_auth_not_configured" });
    expect((await store.getDraft("draft-review-0010")).evidence_review).toBeNull();
    expect(await store.listOwnerReleaseReviews()).toHaveLength(0);
  });

  it("rejects malformed claim manifests before storing an article", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-store-3",
      claim: "A claim",
      evidence_urls: ["http://insecure.example/source", "https://research-two.example/report"],
      citation_indices: [1, 2]
    }];
    expect(await store.createDraft("draft-review-0011", draft))
      .toEqual({ accepted: false, reason: "invalid_claim_evidence_url" });
  });
  it("enforces the four-source evidence limit across all claims at admission", async () => {
    const draft = validDraft();
    draft.claims = [
      { claim_id: "claim-union-1", claim: "First claim", evidence_urls: ["https://evidence.example/a", "https://evidence.example/b"], citation_indices: [1, 2] },
      { claim_id: "claim-union-2", claim: "Second claim", evidence_urls: ["https://evidence.example/a", "https://evidence.example/c"], citation_indices: [1, 2] },
      { claim_id: "claim-union-3", claim: "Third claim", evidence_urls: ["https://evidence.example/d", "https://evidence.example/e"], citation_indices: [1, 2] }
    ];
    expect(await store.createDraft("draft-evidence-union-limit", draft))
      .toEqual({ accepted: false, reason: "claim_evidence_source_limit_exceeded" });
  });

  it("rejects oversized evidence-review payloads before fingerprint verification or storage", async () => {
    const draft = validDraft();
    draft.claims = [{
      claim_id: "claim-store-oversize",
      claim: "The draft store rejects oversized evidence review payloads.",
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const created = await store.createDraft("draft-review-oversize", draft);
    const oversizedLedger = { padding: "x".repeat(50 * 1024) };
    const result = await store.recordEvidenceReview(
      "draft-review-oversize",
      created.artifact.version,
      oversizedLedger,
      {}
    );
    expect(result).toEqual({ recorded: false, reason: "evidence_review_too_large" });
    expect((await store.getDraft("draft-review-oversize")).evidence_review).toBeNull();
  });

  it("requires a cryptographically verified reviewer session for queue metadata and full draft reads", async () => {
    await store.createDraft("draft-review-auth-01", validDraft());
    const queue = await store.listPendingReviewsForReviewer(20, "forged-session");
    const authoringQueue = await store.listNeedsRevisionForReviewer(20, "forged-session");
    const detail = await store.getDraftForReviewer("draft-review-auth-01", "forged-session");
    expect(queue).toMatchObject({ authorized: false, reason: "reviewer_auth_not_configured" });
    expect(authoringQueue).toMatchObject({ authorized: false, reason: "reviewer_auth_not_configured" });
    expect(detail).toMatchObject({ authorized: false, reason: "reviewer_auth_not_configured" });
  });

  it("persists an authenticated evidence review atomically and rejects a concurrent stale write", async () => {
    await runtime.mf.dispose();
    runtime = await createLegacyStoresRuntime({ bindings: REVIEWER_AUTH_BINDINGS });
    store = runtime.drafts.get(runtime.drafts.idFromName("agent-draft-store-authenticated-review"));
    expect(await store.setRuntimePaused(false, 1)).toMatchObject({
      updated: true, paused: false, version: 1
    });

    const id = "draft-authenticated-review-01";
    const draft = validDraft();
    const claim = "Trí tuệ nhân tạo đang thay đổi cách tổ chức nghiên cứu, phát triển phần mềm và tự động hóa quy trình.";
    draft.claims = [{
      claim_id: "claim-authenticated-01",
      claim,
      evidence_urls: [sources[0].url, sources[1].url],
      citation_indices: [1, 2]
    }];
    const retrievedEvidence = [
      {
        source: "OpenAI News", title: "Evidence storage", url: sources[0].url,
        retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked",
        excerpt: "This retrieved excerpt discusses artificial intelligence in research and software workflows, including practical automation, organizational change, evaluation, and operational safeguards."
      },
      {
        source: "Google DeepMind", title: "AI research workflow", url: sources[1].url,
        retrieved_at: "2026-11-19T00:00:00.000Z", status: "source_retrieved_not_fact_checked",
        excerpt: "This second retrieved excerpt discusses artificial intelligence research workflows, software development practices, automation, evaluation methods, and the limitations of deployed systems."
      }
    ];
    const created = await store.createDraft(id, draft, retrievedEvidence);
    expect(created.accepted).toBe(true);
    const storedLedger = await store.storeEvidenceLedger(id, created.artifact.version);
    expect(storedLedger.stored).toBe(true);
    const ledger = storedLedger.artifact.evidence_review.ledger;
    const now = Date.now();
    const reviewerRef = "google:test-reviewer-001";
    const reviewRecord = await recordHumanClaimReview(
      ledger,
      ledger.claims.map(item => ({
        claim_id: item.claim_id,
        decision: "supported",
        reviewer_note: "The reviewed source excerpts directly address the exact claim wording.",
        evidence_reviews: item.sources.map(source => ({
          source_url: source.url,
          decision: "supports",
          reviewer_note: "This retrieved passage supports the exact claim statement under review."
        }))
      })),
      { reviewer_ref: reviewerRef, reviewed_at: new Date(now - 1000).toISOString() },
      { now }
    );
    if (!reviewRecord.ok) throw new Error(`review record rejected: ${reviewRecord.status}`);
    expect(reviewRecord.ok).toBe(true);

    const nowSeconds = Math.floor(Date.now() / 1000);
    const reviewerSessionToken = await makeSignedReviewerSession({
      provider: "google",
      sub: "test-reviewer-001",
      email: "reviewer@gmail.com",
      reviewer_ref: reviewerRef,
      iat: nowSeconds,
      exp: nowSeconds + 300
    });
    const attempts = await Promise.all([
      store.recordEvidenceReview(id, storedLedger.artifact.version, ledger, reviewRecord, reviewerSessionToken),
      store.recordEvidenceReview(id, storedLedger.artifact.version, ledger, reviewRecord, reviewerSessionToken)
    ]);
    expect(attempts.filter(result => result.recorded === true)).toHaveLength(1);
    expect(attempts.filter(result => result.reason === "version_conflict")).toHaveLength(1);

    const persisted = await store.getDraft(id);
    expect(persisted.version).toBe(storedLedger.artifact.version + 1);
    expect(persisted.evidence_review.review_record.status)
      .toBe("human_review_recorded_pending_release_gates");
    expect(persisted.evidence_review.readiness).toBeTruthy();
    expect(persisted.evidence_review.readiness.publication_authorized).toBe(false);
    expect(persisted.evidence_review.readiness.content_published).toBe(false);
    expect(persisted.evidence_review.readiness.social_post_published).toBe(false);
    const persistedBytes =
      new TextEncoder().encode(JSON.stringify(persisted.evidence_review.ledger)).byteLength +
      new TextEncoder().encode(JSON.stringify(persisted.evidence_review.review_record)).byteLength +
      new TextEncoder().encode(JSON.stringify(persisted.evidence_review.readiness)).byteLength;
    expect(
      new TextEncoder().encode(JSON.stringify(persisted.evidence_review.readiness)).byteLength <= 8 * 1024
    ).toBe(true);
    expect(persistedBytes <= 48 * 1024).toBe(true);
    expect(await store.listOwnerReleaseReviews()).toHaveLength(0);
  });

  it("returns bounded queue metadata and retrieves full content by ID", async () => {
    const draft = validDraft(); await store.createDraft("draft-review-0008", draft);
    const [item] = await store.listPendingReviews(1000);
    expect(item.id).toBe("draft-review-0008");
    expect(item).not.toHaveProperty("body_markdown");
    expect((await store.getDraft(item.id)).draft.body_markdown).toBe(draft.body_markdown);
    expect(await store.getDraft("missing-draft-01")).toBeNull();
  });
});
