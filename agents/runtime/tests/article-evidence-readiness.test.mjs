import { describe, it } from "node:test";
import { expect } from "./test-compat.mjs";
import { recordHumanClaimReview } from "../src/human-claim-review.mjs";
import { assessArticleEvidenceReadiness } from "../src/article-evidence-readiness.mjs";

const sources = [
  { source: "OpenAI News", title: "A", url: "https://openai.com/index/a", host: "openai.com", excerpt: "A sufficiently long excerpt about the research topic, methods, limitations and reported observations. ".repeat(2).slice(0, 180) },
  { source: "Google DeepMind", title: "B", url: "https://deepmind.google/blog/b", host: "deepmind.google", excerpt: "A second sufficiently long excerpt about the research topic, methods, limitations and reported observations. ".repeat(2).slice(0, 180) }
];
const ledger = {
  status: "all_claims_traceable_pending_human_review",
  safety: { human_review_required: true, publication_authorized: false },
  claims: [{
    claim_id: "claim-1",
    claim: "The system supports bounded research discovery.",
    status: "traceable_evidence_pending_human_review",
    sources
  }]
};
const reviewer = { reviewer_ref: "editor.dung", reviewed_at: "2026-11-18T12:00:00.000Z" };
const decisions = [{
  claim_id: "claim-1",
  decision: "supported",
  reviewer_note: "Both excerpts directly address the exact claim wording.",
  evidence_reviews: sources.map((source, index) => ({
    source_url: source.url,
    decision: "supports",
    reviewer_note: index === 0
      ? "This source passage directly supports the exact claim wording."
      : "This independent source passage directly supports the exact claim wording."
  }))
}];
const now = Date.parse("2026-11-18T12:01:00.000Z");

function makeDraft(claims = [{
  claim_id: "claim-1",
  claim: ledger.claims[0].claim,
  evidence_urls: sources.map(source => source.url),
  citation_indices: [1, 2]
}]) {
  const words = Array.from({ length: 620 }, () => "nghiên-cứu").join(" ");
  return {
    title: "Hướng dẫn nghiên cứu AI có kiểm soát và an toàn",
    slug: "huong-dan-nghien-cuu-ai-co-kiem-soat",
    meta_description: "Hướng dẫn thực hành nghiên cứu AI có kiểm soát, kiểm tra nguồn, đánh giá bằng chứng và bảo đảm an toàn trước khi xuất bản nội dung.",
    author: "DUNG - AI",
    language: "vi",
    body_markdown: [
      "## Tổng quan",
      ledger.claims[0].claim + " [1] [2] [3]. " + words,
      "## Quy trình",
      "Nội dung chi tiết.",
      "## Kiểm tra",
      "Nội dung chi tiết.",
      "## Giới hạn",
      "Nội dung chi tiết."
    ].join("\n\n"),
    sources: [
      { title: "A", publisher: "OpenAI", url: "https://openai.com/index/a", accessed_at: "2026-11-18" },
      { title: "B", publisher: "DeepMind", url: "https://deepmind.google/blog/b", accessed_at: "2026-11-18" },
      { title: "C", publisher: "Hugging Face", url: "https://huggingface.co/blog/c", accessed_at: "2026-11-18" }
    ],
    copyright_notice: "© DUNG - AI. Nội dung có trích dẫn nguồn.",
    claims
  };
}

async function makeReview(decision = "supported") {
  return recordHumanClaimReview(ledger, [{ ...decisions[0], decision }], reviewer, { now });
}

describe("article evidence readiness", () => {
  it("blocks release eligibility when the reviewer identity is not authenticated", async () => {
    const reviewRecord = await makeReview();
    const result = await assessArticleEvidenceReadiness({ draft: makeDraft(), ledger, reviewRecord, now });
    expect(result).toMatchObject({
      ok: false,
      status: "human_reviewer_identity_not_authenticated",
      reviewer_identity_authenticated: false,
      review_status: "human_review_record_verified",
      publication_authorized: false,
      content_published: false,
      social_post_published: false
    });
  });


  it("binds each reviewed evidence URL to the matching source-list citation index", async () => {
    const reviewRecord = await makeReview();
    const wrongIndex = makeDraft([{
      ...makeDraft().claims[0],
      citation_indices: [2, 1]
    }]);
    const missingMarker = makeDraft();
    missingMarker.body_markdown = missingMarker.body_markdown.replace("[2]", "[3]");
    const wrongIndexResult = await assessArticleEvidenceReadiness({ draft: wrongIndex, ledger, reviewRecord, now });
    const missingMarkerResult = await assessArticleEvidenceReadiness({ draft: missingMarker, ledger, reviewRecord, now });
    expect(wrongIndexResult.issues[0].code).toBe("claim_citation_source_order_mismatch");
    expect(missingMarkerResult.issues[0].code).toBe("claim_inline_citation_missing_from_body");
  });

  it("rejects a negated sentence that merely contains the reviewed claim wording", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      ledger.claims[0].claim,
      "It is false that " + ledger.claims[0].claim
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues).toContainEqual({
      code: "reviewed_claim_missing_from_article_body",
      claim_id: "claim-1"
    });
  });

  it("does not accept inline-code citation markers as prose citations", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      " [1] [2] [3]. ",
      " `[1]` `[2]` `[3]`. "
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues).toContainEqual({
      code: "claim_inline_citation_missing_from_body",
      claim_id: "claim-1",
      citation_index: 1
    });
    expect(result.issues).toContainEqual({
      code: "claim_inline_citation_missing_from_body",
      claim_id: "claim-1",
      citation_index: 2
    });
  });

  it("does not count citations inside multi-backtick inline-code spans as prose citations", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      " [1] [2] [3]. ",
      " ``example ` [1] [2] [3]``. "
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues).toContainEqual({
      code: "claim_inline_citation_missing_from_body",
      claim_id: "claim-1",
      citation_index: 1
    });
    expect(result.issues).toContainEqual({
      code: "claim_inline_citation_missing_from_body",
      claim_id: "claim-1",
      citation_index: 2
    });
  });
  it("distinguishes reviewed claims when inline-code values change", async () => {
    const originalClaim = ledger.claims[0].claim;
    ledger.claims[0].claim = "Mô hình `alpha` hỗ trợ tiếng Việt.";
    try {
      const reviewRecord = await makeReview();
      const draft = makeDraft();
      draft.body_markdown = draft.body_markdown.replace(
        ledger.claims[0].claim,
        "Mô hình `beta` hỗ trợ tiếng Việt [1] [2] [3]."
      );
      const result = await assessArticleEvidenceReadiness({
        draft,
        ledger,
        reviewRecord,
        authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
        now
      });
      expect(result.status).toBe("article_claim_evidence_not_ready");
      expect(result.issues).toContainEqual({
        code: "reviewed_claim_missing_from_article_body",
        claim_id: "claim-1"
      });
    } finally {
      ledger.claims[0].claim = originalClaim;
    }
  });

  it("preserves Markdown link labels when matching reviewed prose claims", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      ledger.claims[0].claim,
      "The system supports [bounded research discovery](https://example.com/research)."
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.ok).toBe(true);
  });

  it("joins soft-wrapped claim lines within a paragraph without crossing block boundaries", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      ledger.claims[0].claim,
      "The system supports\nbounded research discovery."
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.ok).toBe(true);
  });

  it("attaches a citation group to the preceding claim and splits the next sentence without a trailing period", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      ledger.claims[0].claim + " [1] [2] [3]. ",
      ledger.claims[0].claim + " [1] [2] [3] Further explanation follows. "
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.ok).toBe(true);
  });

  it("keeps citation markers inside a sentence rather than splitting the reviewed assertion", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      ledger.claims[0].claim + " [1] [2] [3]. ",
      "The system supports [1] bounded research discovery [2]. "
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.ok).toBe(true);
  });

  it("keeps in-sentence citation groups attached to the complete reviewed assertion", async () => {
    const originalClaim = ledger.claims[0].claim;
    ledger.claims[0].claim = "The system supports bounded research discovery under strict limits.";
    try {
      const reviewRecord = await makeReview();
      const draft = makeDraft();
      draft.body_markdown = draft.body_markdown.replace(
        ledger.claims[0].claim + " [1] [2] [3]. ",
        "The system supports bounded research discovery [1] [2] under strict limits. "
      );
      const result = await assessArticleEvidenceReadiness({
        draft,
        ledger,
        reviewRecord,
        authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
        now
      });
      expect(result.ok).toBe(true);
    } finally {
      ledger.claims[0].claim = originalClaim;
    }
  });

  it("retains the complete citation group when a closing period follows it", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      ledger.claims[0].claim + " [1] [2] [3]. ",
      ledger.claims[0].claim + " [1] [2]. Further explanation follows. "
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.ok).toBe(true);
  });

  it("does not let citations in an unrelated paragraph satisfy a reviewed claim", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown
      .replace(" [1] [2] [3]. ", ". ")
      + "\n\nTài liệu tham khảo bổ sung [1] [2] [3].";
    const result = await assessArticleEvidenceReadiness({ draft, ledger, reviewRecord, now });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues).toContainEqual({
      code: "claim_inline_citation_missing_from_body",
      claim_id: "claim-1",
      citation_index: 1
    });
  });

  it("requires every reviewed claim to appear in the article body", async () => {
    const reviewRecord = await makeReview();
    const missing = makeDraft();
    missing.body_markdown = missing.body_markdown.replace(ledger.claims[0].claim, "Một nội dung khác không chứa tuyên bố đã duyệt.");
    const result = await assessArticleEvidenceReadiness({
      draft: missing,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result).toMatchObject({
      ok: false,
      status: "article_claim_evidence_not_ready",
      publication_authorized: false
    });
    expect(result.issues).toContainEqual({
      code: "reviewed_claim_missing_from_article_body",
      claim_id: "claim-1"
    });
  });

  it("does not match opposite signed numeric values to a reviewed claim", async () => {
    const signedClaim = "Giá trị thay đổi -5 đơn vị.";
    const signedLedger = {
      ...ledger,
      claims: [{ ...ledger.claims[0], claim: signedClaim }]
    };
    const signedDecision = {
      ...decisions[0],
      claim_id: "claim-1",
      reviewer_note: "Nguồn xác nhận chính xác giá trị âm đã nêu trong luận điểm.",
      evidence_reviews: sources.map(source => ({
        source_url: source.url,
        decision: "supports",
        reviewer_note: "Trích đoạn nguồn xác nhận giá trị âm và ngữ cảnh của luận điểm này."
      }))
    };
    const reviewRecord = await recordHumanClaimReview(signedLedger, [signedDecision], reviewer, { now });
    const draft = makeDraft([{
      claim_id: "claim-1",
      claim: signedClaim,
      evidence_urls: sources.map(source => source.url),
      citation_indices: [1, 2]
    }]);
    draft.body_markdown = draft.body_markdown.replace(ledger.claims[0].claim, "Giá trị thay đổi +5 đơn vị.");
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger: signedLedger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues.some(issue => issue.code === "reviewed_claim_missing_from_article_body")).toBe(true);
    expect(result.issues.some(issue => issue.code === "unreviewed_quantitative_claim_candidate")).toBe(true);
  });
  it("blocks numeric factual sentences that are absent from the reviewed claim manifest", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      "## Quy trình",
      "## Quy trình\n\nTỷ lệ xử lý thành công đạt 95% trong năm 2026. [1]\n"
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues.some(issue =>
      issue.code === "unreviewed_quantitative_claim_candidate" &&
      issue.excerpt === "Tỷ lệ xử lý thành công đạt 95% trong năm 2026."
    )).toBe(true);
    expect(result.publication_authorized).toBe(false);
  });

  it("flags an added numeric assertion appended to an otherwise reviewed sentence", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      ledger.claims[0].claim + " [1] [2] [3].",
      ledger.claims[0].claim + " và cải thiện kết quả thêm 95% [1] [2] [3]."
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues.some(issue =>
      issue.code === "unreviewed_quantitative_claim_candidate" &&
      issue.excerpt.includes("95%")
    )).toBe(true);
    expect(result.publication_authorized).toBe(false);
  });

  it("preserves en-dash negative signs and percentage units in reviewed quantitative claims", async () => {
    const cases = [
      { claim: "Giá trị thay đổi –5 đơn vị.", article: "Giá trị thay đổi 5 đơn vị." },
      { claim: "Giá trị thay đổi 5 đơn vị.", article: "Giá trị thay đổi –**5** đơn vị." },
      { claim: "Tỷ lệ xử lý thành công đạt 5%.", article: "Tỷ lệ xử lý thành công đạt 5." },
      { claim: "Tỷ lệ xử lý thành công đạt (5%).", article: "Tỷ lệ xử lý thành công đạt (5)." },
      { claim: "Tỷ lệ xử lý thành công đạt 5 %/năm.", article: "Tỷ lệ xử lý thành công đạt 5/năm." }
    ];
    for (const item of cases) {
      const numericLedger = structuredClone(ledger);
      numericLedger.claims[0].claim = item.claim;
      const numericReview = await recordHumanClaimReview(
        numericLedger,
        [{ ...decisions[0] }],
        reviewer,
        { now }
      );
      const draft = makeDraft([{
        claim_id: "claim-1",
        claim: item.claim,
        evidence_urls: sources.map(source => source.url),
        citation_indices: [1, 2]
      }]);
      draft.body_markdown = draft.body_markdown.replace(
        ledger.claims[0].claim + " [1] [2] [3]. ",
        item.article + " [1] [2] [3]. "
      );
      const result = await assessArticleEvidenceReadiness({
        draft,
        ledger: numericLedger,
        reviewRecord: numericReview,
        authenticatedReviewer: { authenticated: true, reviewer_ref: numericReview.reviewer_ref },
        now
      });
      expect(result.status).toBe("article_claim_evidence_not_ready");
      expect(result.issues).toContainEqual({
        code: "reviewed_claim_missing_from_article_body",
        claim_id: "claim-1"
      });
    }
  });

  it("does not treat ordered-list numbering as an unreviewed quantitative claim", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      "## Quy trình",
      "## Quy trình\n\n1. Chuẩn bị dữ liệu.\n2. Kiểm tra nguồn."
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("eligible_for_owner_release_review");
    expect(result.quantitative_claim_scan).toEqual({ status: "heuristic_scan_completed", unreviewed_candidates: 0 });
  });

  it("still flags quantitative statements inside ordered-list items", async () => {
    const reviewRecord = await makeReview();
    const draft = makeDraft();
    draft.body_markdown = draft.body_markdown.replace(
      "## Quy trình",
      "## Quy trình\n\n1. Tỷ lệ xử lý đạt 95% trong năm 2026. [1]"
    );
    const result = await assessArticleEvidenceReadiness({
      draft,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues.some(issue => issue.code === "unreviewed_quantitative_claim_candidate" && issue.excerpt.includes("95%"))).toBe(true);
  });

  it("does not treat inline numeric citation markers as quantitative claim candidates", async () => {
    const reviewRecord = await makeReview();
    const result = await assessArticleEvidenceReadiness({
      draft: makeDraft(),
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("eligible_for_owner_release_review");
    expect(result.quantitative_claim_scan).toEqual({
      status: "heuristic_scan_completed",
      unreviewed_candidates: 0
    });
  });

  it("does not count reviewed claim wording found only inside fenced code", async () => {
    const reviewRecord = await makeReview();
    const codeOnly = makeDraft();
    codeOnly.body_markdown = codeOnly.body_markdown.replace(
      ledger.claims[0].claim,
      "```text\n" + ledger.claims[0].claim + "\n```"
    );
    const result = await assessArticleEvidenceReadiness({
      draft: codeOnly,
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues).toContainEqual({
      code: "reviewed_claim_missing_from_article_body",
      claim_id: "claim-1"
    });
  });

  it("rejects absent or duplicate claim citation indices", async () => {
    const reviewRecord = await makeReview();
    const absent = makeDraft([{ ...makeDraft().claims[0], citation_indices: undefined }]);
    const duplicate = makeDraft([{ ...makeDraft().claims[0], citation_indices: [1, 1] }]);
    const absentResult = await assessArticleEvidenceReadiness({ draft: absent, ledger, reviewRecord, now });
    const duplicateResult = await assessArticleEvidenceReadiness({ draft: duplicate, ledger, reviewRecord, now });
    expect(absentResult.issues[0].code).toBe("claim_inline_citations_invalid");
    expect(duplicateResult.issues[0].code).toBe("claim_inline_citations_invalid");
  });
  it("surfaces contradictory evidence and blocks article readiness", async () => {
    const reviewRecord = await recordHumanClaimReview(ledger, [{
      ...decisions[0],
      decision: "needs_revision",
      evidence_reviews: [
        { source_url: sources[0].url, decision: "supports", reviewer_note: "This excerpt supports the exact claim wording." },
        { source_url: sources[1].url, decision: "contradicts", reviewer_note: "This excerpt reports an incompatible result." }
      ]
    }], reviewer, { now });
    const result = await assessArticleEvidenceReadiness({
      draft: makeDraft(),
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues).toContainEqual({
      code: "claim_not_reviewed_as_supported",
      claim_id: "claim-1",
      decision: "needs_revision"
    });
    expect(result.evidence_summary).toMatchObject({
      claims_with_contradicting_evidence: ["claim-1"],
      evidence_decision_counts: { supports: 1, contradicts: 1, insufficient: 0 },
      contradiction_count: 1
    });
    expect(result.publication_authorized).toBe(false);
  });

  it("rejects claims that were not reviewed as supported", async () => {
    const reviewRecord = await makeReview("needs_revision");
    const result = await assessArticleEvidenceReadiness({ draft: makeDraft(), ledger, reviewRecord, now });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues[0].code).toBe("claim_not_reviewed_as_supported");
  });

  it("rejects claim text or evidence mappings that differ from the reviewed snapshot", async () => {
    const reviewRecord = await makeReview();
    const changedClaim = makeDraft([{ ...makeDraft().claims[0], claim: "Different wording." }]);
    const changedEvidence = makeDraft([{ ...makeDraft().claims[0], evidence_urls: ["https://openai.com/index/a"] }]);
    const claimResult = await assessArticleEvidenceReadiness({ draft: changedClaim, ledger, reviewRecord, now });
    const evidenceResult = await assessArticleEvidenceReadiness({ draft: changedEvidence, ledger, reviewRecord, now });
    expect(claimResult.issues[0].code).toBe("claim_text_mismatch");
    expect(evidenceResult.issues[0].code).toBe("claim_evidence_mapping_mismatch");
  });

  it("requires reviewed evidence URLs to appear in the article reference list", async () => {
    const reviewRecord = await makeReview();
    const draft = { ...makeDraft(), sources: makeDraft().sources.slice(1) };
    const result = await assessArticleEvidenceReadiness({ draft, ledger, reviewRecord, now });
    expect(result.status).toBe("article_claim_evidence_not_ready");
    expect(result.issues[0].code).toBe("reviewed_evidence_missing_from_article_sources");
  });

  it("rejects invalid review records and incomplete article claim manifests", async () => {
    const reviewRecord = await makeReview();
    const alteredRecord = { ...reviewRecord, claims: reviewRecord.claims.map(claim => ({ ...claim, reviewer_note: "Tampered reviewer note." })) };
    const badReview = await assessArticleEvidenceReadiness({ draft: makeDraft(), ledger, reviewRecord: alteredRecord, now });
    const missingManifest = await assessArticleEvidenceReadiness({ draft: { ...makeDraft(), claims: [] }, ledger, reviewRecord, now });
    expect(badReview.status).toBe("human_review_record_not_verified");
    expect(missingManifest.status).toBe("article_claim_manifest_invalid");
  });

  it("still requires the independent article structure and safety quality gate", async () => {
    const reviewRecord = await makeReview();
    const draft = { ...makeDraft(), title: "Too short" };
    const result = await assessArticleEvidenceReadiness({ draft, ledger, reviewRecord, now });
    expect(result.status).toBe("article_quality_gate_failed");
    expect(result.publication_authorized).toBe(false);
  });

  it("marks evidence review eligible for owner review only when the verified Google principal matches", async () => {
    const reviewRecord = await makeReview();
    const result = await assessArticleEvidenceReadiness({
      draft: makeDraft(),
      ledger,
      reviewRecord,
      authenticatedReviewer: { authenticated: true, reviewer_ref: reviewRecord.reviewer_ref },
      now
    });
    expect(result).toMatchObject({
      ok: true,
      status: "eligible_for_owner_release_review",
      review_status: "human_review_record_verified",
      publication_authorized: false,
      content_published: false,
      social_post_published: false
    });
  });

});
